//! Bulk map algorithms. Each function mirrors the TypeScript version in `world/grid.ts` and
//! `world/plan-route.ts` step for step, including visit order, so results are identical.

const DIRECTIONS: [(i64, i64); 8] = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, -1), (-1, 1), (1, 1)];

#[derive(Clone, Copy, PartialEq)]
pub struct Portal {
    pub x: f64,
    pub y: f64,
    pub radius_x: f64,
    pub radius_y: f64,
}

pub struct Grid {
    columns: i64,
    rows: i64,
    walkable: Vec<bool>,
    /// The map's portals as of the last call; region and main-area caches keep the portals of the call that built them.
    pub portals: Vec<Portal>,
    regions: Option<Vec<i32>>,
    main: Option<(f64, Vec<bool>)>,
}

type Cell = (i64, i64);

impl Grid {
    /// `walkable` holds the UTF-16 code units of the map's walkable string.
    pub fn new(columns: i64, rows: i64, walkable: &[u16]) -> Self {
        Grid {
            columns,
            rows,
            walkable: walkable.iter().map(|&unit| unit == u16::from(b'1')).collect(),
            portals: Vec::new(),
            regions: None,
            main: None,
        }
    }

    fn key(&self, (x, y): Cell) -> i64 {
        y * self.columns + x
    }

    pub fn is_walkable(&self, (x, y): Cell) -> bool {
        x >= 0
            && y >= 0
            && x < self.columns
            && y < self.rows
            && self.walkable.get((y * self.columns + x) as usize).copied().unwrap_or(false)
    }

    fn portal_at(&self, (x, y): Cell) -> bool {
        self.portals.iter().any(|portal| portal.x == x as f64 && portal.y == y as f64)
    }

    fn can_step(&self, from: Cell, to: Cell) -> bool {
        let dx = to.0 - from.0;
        let dy = to.1 - from.1;
        if dx.abs().max(dy.abs()) != 1 || !self.is_walkable(to) {
            return false;
        }
        if dx.abs() == 1 && dy.abs() == 1 {
            return self.is_walkable((from.0 + dx, from.1)) && self.is_walkable((from.0, from.1 + dy));
        }
        true
    }

    fn regions(&mut self) -> &[i32] {
        if self.regions.is_none() {
            let size = (self.columns * self.rows).max(0) as usize;
            let mut region = vec![-1i32; size];
            let mut next = 0;
            for seed in 0..size {
                let seed_cell = (seed as i64 % self.columns, seed as i64 / self.columns);
                if region[seed] >= 0 || !self.is_walkable(seed_cell) || self.portal_at(seed_cell) {
                    continue;
                }
                region[seed] = next;
                let mut frontier = vec![seed_cell];
                while let Some(cell) = frontier.pop() {
                    for (dx, dy) in DIRECTIONS {
                        let neighbor = (cell.0 + dx, cell.1 + dy);
                        if !self.can_step(cell, neighbor) {
                            continue;
                        }
                        let key = self.key(neighbor) as usize;
                        if region[key] >= 0 || self.portal_at(neighbor) {
                            continue;
                        }
                        region[key] = next;
                        frontier.push(neighbor);
                    }
                }
                next += 1;
            }
            self.regions = Some(region);
        }
        self.regions.as_deref().unwrap_or(&[])
    }

    /// Region of the cell at `key`, or `None` where the TypeScript array read gives `undefined`.
    fn region_at(&mut self, key: i64) -> Option<i32> {
        let regions = self.regions();
        if key < 0 {
            return None;
        }
        regions.get(key as usize).copied()
    }

    fn touched_regions(&mut self, cell: Cell) -> Vec<Option<i32>> {
        self.regions();
        if !self.portal_at(cell) {
            return vec![self.region_at(self.key(cell))];
        }
        let mut touched = Vec::new();
        for (dx, dy) in DIRECTIONS {
            let neighbor = (cell.0 + dx, cell.1 + dy);
            if self.can_step(cell, neighbor) && !self.portal_at(neighbor) {
                touched.push(self.region_at(self.key(neighbor)));
            }
        }
        touched
    }

    pub fn is_reachable(&mut self, from: Cell, to: Cell) -> bool {
        if !self.is_walkable(to) {
            return false;
        }
        if from == to || self.can_step(from, to) {
            return true;
        }
        let target = self.touched_regions(to);
        self.touched_regions(from)
            .into_iter()
            .any(|region| matches!(region, Some(r) if r >= 0) && target.contains(&region))
    }

    fn in_portal_ring(&self, (x, y): Cell, cell_size: f64) -> bool {
        let (x, y) = (x as f64, y as f64);
        self.portals.iter().any(|portal| {
            let nearest_x = portal.x.max(x - 0.5).min(x + 0.5);
            let nearest_y = portal.y.max(y - 0.5).min(y + 0.5);
            let a = (nearest_x - portal.x) * cell_size / portal.radius_x;
            let b = (nearest_y - portal.y) * cell_size / portal.radius_y;
            a * a + b * b <= 1.0
        })
    }

    fn open(&self, cell: Cell, cell_size: f64) -> bool {
        self.is_walkable(cell) && !self.in_portal_ring(cell, cell_size)
    }

    /// One client route-planning step: the neighbor must be open, and for a diagonal step both side cells too.
    fn open_steps(&self, from: Cell, cell_size: f64) -> impl Iterator<Item = Cell> + '_ {
        DIRECTIONS.iter().filter_map(move |&(dx, dy)| {
            let next = (from.0 + dx, from.1 + dy);
            let ok = self.open(next, cell_size)
                && (next.0 == from.0
                    || next.1 == from.1
                    || (self.open((next.0, from.1), cell_size) && self.open((from.0, next.1), cell_size)));
            ok.then_some(next)
        })
    }

    fn ensure_main_area(&mut self, cell_size: f64) {
        if !matches!(&self.main, Some((size, _)) if *size == cell_size) {
            let size = (self.columns * self.rows).max(0) as usize;
            let mut label = vec![-1i64; size];
            let mut sizes: Vec<u64> = Vec::new();
            for seed in 0..size {
                let seed_cell = (seed as i64 % self.columns, seed as i64 / self.columns);
                if label[seed] >= 0 || !self.open(seed_cell, cell_size) {
                    continue;
                }
                let id = sizes.len() as i64;
                sizes.push(1);
                label[seed] = id;
                let mut frontier = vec![seed_cell];
                while let Some(current) = frontier.pop() {
                    let steps: Vec<Cell> = self.open_steps(current, cell_size).collect();
                    for next in steps {
                        let key = self.key(next) as usize;
                        if label[key] >= 0 {
                            continue;
                        }
                        label[key] = id;
                        sizes[id as usize] += 1;
                        frontier.push(next);
                    }
                }
            }
            // `sizes.indexOf(Math.max(...sizes))`: the first largest area, or -1 when there is none.
            let mut largest = -1i64;
            let mut best = 0u64;
            for (index, &count) in sizes.iter().enumerate() {
                if largest < 0 || count > best {
                    largest = index as i64;
                    best = count;
                }
            }
            let main = label.iter().map(|&value| value == largest).collect();
            self.main = Some((cell_size, main));
        }
    }

    pub fn is_standable(&mut self, cell: Cell, cell_size: f64) -> bool {
        if !self.is_walkable(cell) {
            return false;
        }
        self.ensure_main_area(cell_size);
        let main: &[bool] = self.main.as_ref().map(|(_, main)| main.as_slice()).unwrap_or(&[]);
        let on_main = |(x, y): Cell| main.get((y * self.columns + x) as usize).copied().unwrap_or(false);
        on_main(cell) || self.open_steps(cell, cell_size).any(on_main)
    }

    pub fn nearest_standable(&mut self, cell: Cell, cell_size: f64) -> Option<Cell> {
        for radius in 0..self.columns.max(self.rows) {
            for y in cell.1 - radius..=cell.1 + radius {
                for x in cell.0 - radius..=cell.0 + radius {
                    if (x - cell.0).abs().max((y - cell.1).abs()) == radius && self.is_standable((x, y), cell_size) {
                        return Some((x, y));
                    }
                }
            }
        }
        None
    }

    pub fn has_line_of_sight(&self, from: Cell, to: Cell, goal: Cell) -> bool {
        if !self.is_walkable(to) {
            return false;
        }
        let nx = (to.0 - from.0).abs();
        let ny = (to.1 - from.1).abs();
        let sx = (to.0 - from.0).signum();
        let sy = (to.1 - from.1).signum();
        let (mut x, mut y) = from;
        let clear = |cell: Cell| self.is_walkable(cell) && (cell == goal || !self.portal_at(cell));
        let (mut ix, mut iy) = (0, 0);
        while ix < nx || iy < ny {
            let decision = (1 + 2 * ix) * ny - (1 + 2 * iy) * nx;
            if decision == 0 {
                if !clear((x + sx, y)) || !clear((x, y + sy)) {
                    return false;
                }
                x += sx;
                y += sy;
                ix += 1;
                iy += 1;
            } else if decision < 0 {
                x += sx;
                ix += 1;
            } else {
                y += sy;
                iy += 1;
            }
            if !clear((x, y)) {
                return false;
            }
        }
        true
    }

    /// Breadth-first cells from `start` to `goal`, both included, as `planRoute` walks them before pulling.
    pub fn route_cells(&self, start: Cell, goal: Cell) -> Option<Vec<Cell>> {
        let mut previous = Previous::new((self.columns * self.rows).max(0) as usize);
        previous.set(self.key(start), start);
        let mut frontier = vec![start];
        let mut cursor = 0;
        while cursor < frontier.len() && !previous.has(self.key(goal)) {
            let current = frontier[cursor];
            if !(cursor > 0 && self.portal_at(current)) {
                for (dx, dy) in DIRECTIONS {
                    let neighbor = (current.0 + dx, current.1 + dy);
                    if !previous.has(self.key(neighbor)) && self.can_step(current, neighbor) {
                        previous.set(self.key(neighbor), current);
                        frontier.push(neighbor);
                    }
                }
            }
            cursor += 1;
        }
        if !previous.has(self.key(goal)) {
            return None;
        }
        let mut cells = vec![goal];
        let mut head = goal;
        while self.key(head) != self.key(start) {
            head = previous.get(self.key(head))?;
            cells.push(head);
        }
        cells.reverse();
        Some(cells)
    }
}

/// The `previous` map of `planRoute`, keyed like the TypeScript version by `y * columns + x`. Only the start and
/// the goal can have keys outside the map, so those few keys live in a short list.
struct Previous {
    dense: Vec<Option<Cell>>,
    outside: Vec<(i64, Cell)>,
}

impl Previous {
    fn new(size: usize) -> Self {
        Previous { dense: vec![None; size], outside: Vec::new() }
    }

    fn get(&self, key: i64) -> Option<Cell> {
        if key >= 0 && (key as usize) < self.dense.len() {
            return self.dense[key as usize];
        }
        self.outside.iter().find(|(k, _)| *k == key).map(|(_, cell)| *cell)
    }

    fn has(&self, key: i64) -> bool {
        self.get(key).is_some()
    }

    fn set(&mut self, key: i64, cell: Cell) {
        if key >= 0 && (key as usize) < self.dense.len() {
            self.dense[key as usize] = Some(cell);
        } else if let Some(entry) = self.outside.iter_mut().find(|(k, _)| *k == key) {
            entry.1 = cell;
        } else {
            self.outside.push((key, cell));
        }
    }
}
