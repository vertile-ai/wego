/**
 * Pure functions over a walkable map grid. The client plans routes on the same cells; the server only checks
 * them with the same step rules.
 */
export type Cell = readonly [number, number];

export interface MapPortal {
  cell: Cell;
  /** Radii of the ellipse around the portal's outer glow edge, in map pixels. */
  radii: Cell;
  targetMapId: string;
  arrival: Cell;
}

export interface MapGrid {
  id: string;
  name: string;
  moveSpeed: number;
  columns: number;
  rows: number;
  spawn: Cell;
  portals: MapPortal[];
  walkable: string;
}

/** Duration of one straight segment between two cells, in milliseconds. */
export type SegmentDuration = (from: Cell, to: Cell) => number;

const DIRECTIONS: readonly Cell[] = [
  [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1],
];

/** Overlays this request's dynamic blocked cells without modifying the static map or the region caches. */
export function overlayDynamicBlocks<M extends MapGrid>(map: M, blockedCells: readonly Cell[]): M {
  if (blockedCells.length === 0) return map;
  const walkable = map.walkable.split("");
  for (const [x, y] of blockedCells) {
    if (x < 0 || y < 0 || x >= map.columns || y >= map.rows) continue;
    walkable[y * map.columns + x] = "0";
  }
  return { ...map, walkable: walkable.join("") };
}

export function isWalkable(map: MapGrid, [x, y]: Cell): boolean {
  return x >= 0 && y >= 0 && x < map.columns && y < map.rows && map.walkable[y * map.columns + x] === "1";
}

export function portalAt(map: MapGrid, [x, y]: Cell): MapPortal | undefined {
  return map.portals.find((portal) => portal.cell[0] === x && portal.cell[1] === y);
}

/** Whether a pixel position has entered a portal's main ellipse; the outer glow does not count. */
export function portalAtPosition(map: MapGrid, [x, y]: Cell, cellSize: number): MapPortal | undefined {
  return map.portals.find(portal => {
    const dx = (x - portal.cell[0] * cellSize) / portal.radii[0];
    const dy = (y - portal.cell[1] * cellSize) / portal.radii[1];
    return dx * dx + dy * dy <= 1 + 1e-9;
  });
}

/**
 * Checks the real route segment by segment within the allowed time window, so a grazing entry is not missed
 * by sampling a single point.
 */
export function portalOnRoute(
  map: MapGrid,
  from: Cell,
  route: readonly Cell[],
  earliestMs: number,
  latestMs: number,
  cellSize: number,
  segmentDurationMs: SegmentDuration,
): MapPortal | undefined {
  let origin: Cell = [from[0] * cellSize, from[1] * cellSize];
  let originCell = from;
  if (latestMs < 0) return portalAtPosition(map, origin, cellSize);
  let startedAt = 0;
  for (const cell of route) {
    const target: Cell = [cell[0] * cellSize, cell[1] * cellSize];
    const duration = segmentDurationMs(originCell, cell);
    const first = Math.max(0, (earliestMs - startedAt) / duration);
    const last = Math.min(1, (latestMs - startedAt) / duration);
    if (first <= last) {
      const start: Cell = [origin[0] + (target[0] - origin[0]) * first, origin[1] + (target[1] - origin[1]) * first];
      const end: Cell = [origin[0] + (target[0] - origin[0]) * last, origin[1] + (target[1] - origin[1]) * last];
      const portal = map.portals.find(entry => {
        const ox = (start[0] - entry.cell[0] * cellSize) / entry.radii[0];
        const oy = (start[1] - entry.cell[1] * cellSize) / entry.radii[1];
        const c = ox * ox + oy * oy - 1;
        if (c <= 1e-9) return true;
        const dx = (end[0] - start[0]) / entry.radii[0];
        const dy = (end[1] - start[1]) / entry.radii[1];
        const a = dx * dx + dy * dy;
        const b = 2 * (ox * dx + oy * dy);
        const discriminant = b * b - 4 * a * c;
        if (a <= 1e-12 || discriminant < 0) return false;
        const fraction = (-b - Math.sqrt(discriminant)) / (2 * a);
        return fraction >= 0 && fraction <= 1 + 1e-9;
      });
      if (portal) return portal;
    }
    startedAt += duration;
    origin = target;
    originCell = cell;
  }
  return latestMs >= startedAt ? portalAtPosition(map, origin, cellSize) : undefined;
}

/** One of the eight neighbors, walkable, and not cutting a blocked corner. */
export function canStep(map: MapGrid, from: Cell, to: Cell): boolean {
  if (Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])) !== 1) return false;
  if (!isWalkable(map, to)) return false;
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  if (Math.abs(dx) === 1 && Math.abs(dy) === 1) {
    return isWalkable(map, [from[0] + dx, from[1]]) && isWalkable(map, [from[0], from[1] + dy]);
  }
  return true;
}

/**
 * Cells sampled for movement timing, one per step along the longer axis. Route validation uses a `LineOfSight`
 * instead (by default `hasLineOfSight` over `supercoverCells`), so these samples are not a complete list of the
 * cells a segment passes through.
 */
export function segmentCells(from: Cell, to: Cell): Cell[] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const cells: Cell[] = [];
  for (let k = 1; k <= steps; k++) {
    cells.push([from[0] + Math.floor(dx * k / steps + 0.5), from[1] + Math.floor(dy * k / steps + 0.5)]);
  }
  return cells;
}

/**
 * Whether a straight walk from `from` to `to` is clear: given the map, the two cells and the route goal.
 * Route validation and route planning take this as a strategy so a game can supply its own collision rule.
 */
export type LineOfSight = (map: MapGrid, from: Cell, to: Cell, goal: Cell) => boolean;

/**
 * Supercover line: every cell a straight segment between the centres of `from` and `to` passes through,
 * in walking order, excluding `from` and including `to`. When the segment passes exactly through a cell
 * corner, both cells beside the corner are included before the diagonal cell.
 */
export function supercoverCells(from: Cell, to: Cell): Cell[] {
  const nx = Math.abs(to[0] - from[0]);
  const ny = Math.abs(to[1] - from[1]);
  const sx = Math.sign(to[0] - from[0]);
  const sy = Math.sign(to[1] - from[1]);
  let x = from[0];
  let y = from[1];
  const cells: Cell[] = [];
  for (let ix = 0, iy = 0; ix < nx || iy < ny;) {
    // Compares the parameters of the next vertical boundary, (ix + 0.5) / nx, and the next horizontal boundary,
    // (iy + 0.5) / ny, in integers.
    const decision = (1 + 2 * ix) * ny - (1 + 2 * iy) * nx;
    if (decision === 0) {
      cells.push([x + sx, y], [x, y + sy]);
      x += sx;
      y += sy;
      ix++;
      iy++;
    } else if (decision < 0) {
      x += sx;
      ix++;
    } else {
      y += sy;
      iy++;
    }
    cells.push([x, y]);
  }
  return cells;
}

/** Default line of sight: every supercover cell walkable, and a portal cell only as the goal. */
export function hasLineOfSight(map: MapGrid, from: Cell, to: Cell, goal: Cell): boolean {
  if (!isWalkable(map, to)) return false;
  return supercoverCells(from, to).every(cell =>
    isWalkable(map, cell) && ((cell[0] === goal[0] && cell[1] === goal[1]) || !portalAt(map, cell)));
}

/** Keeps every later position lookup cheap: a route is re-expanded into cells on each lookup. */
export const MAX_ROUTE_WAYPOINTS = 64;

/** A client-planned route: turning points after `from`, each straight segment clear, portals only at the end. */
export function isValidRoute(map: MapGrid, from: Cell, route: readonly Cell[], lineOfSight: LineOfSight): boolean {
  if (route.length === 0 || route.length > MAX_ROUTE_WAYPOINTS) return false;
  const goal = route.at(-1)!;
  let previous = from;
  for (const waypoint of route) {
    if (waypoint[0] === previous[0] && waypoint[1] === previous[1]) return false;
    if (!lineOfSight(map, previous, waypoint, goal)) return false;
    previous = waypoint;
  }
  return true;
}

const regionsByMap = new WeakMap<MapGrid, Int32Array>();

/** Connected region of each walkable cell over legal steps; portals end a walk, so they join no region. */
function regionsOf(map: MapGrid): Int32Array {
  let region = regionsByMap.get(map);
  if (region) return region;
  region = new Int32Array(map.columns * map.rows).fill(-1);
  let next = 0;
  for (let seed = 0; seed < region.length; seed++) {
    const seedCell: Cell = [seed % map.columns, Math.floor(seed / map.columns)];
    if (region[seed] >= 0 || !isWalkable(map, seedCell) || portalAt(map, seedCell)) continue;
    region[seed] = next;
    const frontier: Cell[] = [seedCell];
    while (frontier.length > 0) {
      const cell = frontier.pop()!;
      for (const [dx, dy] of DIRECTIONS) {
        const neighbor: Cell = [cell[0] + dx, cell[1] + dy];
        const key = neighbor[1] * map.columns + neighbor[0];
        if (!canStep(map, cell, neighbor) || region[key] >= 0 || portalAt(map, neighbor)) continue;
        region[key] = next;
        frontier.push(neighbor);
      }
    }
    next++;
  }
  regionsByMap.set(map, region);
  return region;
}

/** Regions a cell can step into; a portal touches its neighbors' regions. */
function touchedRegions(map: MapGrid, cell: Cell): number[] {
  const region = regionsOf(map);
  if (!portalAt(map, cell)) return [region[cell[1] * map.columns + cell[0]]];
  return DIRECTIONS
    .map(([dx, dy]): Cell => [cell[0] + dx, cell[1] + dy])
    .filter((neighbor) => canStep(map, cell, neighbor) && !portalAt(map, neighbor))
    .map((neighbor) => region[neighbor[1] * map.columns + neighbor[0]]);
}

/**
 * Client route planning treats every whole cell touched by a portal's ellipse as portal area; it may only be
 * entered when that portal is the goal.
 */
function inPortalRing(map: MapGrid, [x, y]: Cell, cellSize: number): boolean {
  return map.portals.some(({ cell, radii }) => {
    const nearestX = Math.min(Math.max(cell[0], x - 0.5), x + 0.5);
    const nearestY = Math.min(Math.max(cell[1], y - 0.5), y + 0.5);
    return ((nearestX - cell[0]) * cellSize / radii[0]) ** 2 + ((nearestY - cell[1]) * cellSize / radii[1]) ** 2 <= 1;
  });
}

const mainAreaByMap = new WeakMap<MapGrid, { cellSize: number; main: Uint8Array }>();

/** The largest walkable area connected without stepping on portal-ring cells: the map's main ground. */
function mainArea(map: MapGrid, cellSize: number): Uint8Array {
  const cached = mainAreaByMap.get(map);
  if (cached && cached.cellSize === cellSize) return cached.main;
  const label = new Int32Array(map.columns * map.rows).fill(-1);
  const open = (cell: Cell) => isWalkable(map, cell) && !inPortalRing(map, cell, cellSize);
  const sizes: number[] = [];
  for (let seed = 0; seed < label.length; seed++) {
    const seedCell: Cell = [seed % map.columns, Math.floor(seed / map.columns)];
    if (label[seed] >= 0 || !open(seedCell)) continue;
    const id = sizes.length;
    sizes.push(1);
    label[seed] = id;
    const frontier: Cell[] = [seedCell];
    while (frontier.length > 0) {
      const current = frontier.pop()!;
      for (const next of openSteps(current, open)) {
        const key = next[1] * map.columns + next[0];
        if (label[key] >= 0) continue;
        label[key] = id;
        sizes[id]++;
        frontier.push(next);
      }
    }
  }
  const largest = sizes.indexOf(Math.max(...sizes));
  const main = new Uint8Array(label.length);
  for (let index = 0; index < label.length; index++) if (label[index] === largest) main[index] = 1;
  mainAreaByMap.set(map, { cellSize, main });
  return main;
}

/** One client route-planning step: the neighbor must be open, and for a diagonal step both side cells too. */
function openSteps(from: Cell, open: (cell: Cell) => boolean): Cell[] {
  return DIRECTIONS
    .map(([dx, dy]): Cell => [from[0] + dx, from[1] + dy])
    .filter((next) => open(next) && (next[0] === from[0] || next[1] === from[1]
      || (open([next[0], from[1]]) && open([from[0], next[1]]))));
}

/**
 * A cell a walk can start from: on the main ground, or one client route-planning step away from it.
 * From a portal center or a dead end sealed by portal-ring cells, the client cannot plan any route.
 */
export function isStandable(map: MapGrid, cell: Cell, cellSize: number): boolean {
  if (!isWalkable(map, cell)) return false;
  const main = mainArea(map, cellSize);
  const onMain = ([x, y]: Cell) => main[y * map.columns + x] === 1;
  return onMain(cell) || openSteps(cell, (next) => isWalkable(map, next) && !inPortalRing(map, next, cellSize)).some(onMain);
}

/** The standable cell nearest to `cell`, searching outward ring by ring. */
export function nearestStandableCell(map: MapGrid, cell: Cell, cellSize: number): Cell {
  for (let radius = 0; radius < Math.max(map.columns, map.rows); radius++) {
    for (let y = cell[1] - radius; y <= cell[1] + radius; y++) {
      for (let x = cell[0] - radius; x <= cell[0] + radius; x++) {
        if (Math.max(Math.abs(x - cell[0]), Math.abs(y - cell[1])) === radius && isStandable(map, [x, y], cellSize)) return [x, y];
      }
    }
  }
  throw new Error(`地图「${map.name}」没有可站立的格子。`);
}

/** Whether `to` can be walked to from `from` on this map, without searching for the route. */
export function isReachable(map: MapGrid, from: Cell, to: Cell): boolean {
  if (!isWalkable(map, to)) return false;
  if ((from[0] === to[0] && from[1] === to[1]) || canStep(map, from, to)) return true;
  const targetRegions = touchedRegions(map, to);
  return touchedRegions(map, from).some((region) => region >= 0 && targetRegions.includes(region));
}

export interface RouteStep {
  cell: Cell;
  /** Arrival in whole milliseconds after the walk starts, so clock arithmetic never drifts across a step boundary. */
  atMs: number;
  /** Index of the route waypoint this step heads toward. */
  segment: number;
}

/** Expands turning points into the cells walked, keeping each whole segment's timing so steps are not rounded one by one. */
export function routeStepsWith(from: Cell, route: readonly Cell[], segmentDurationMs: SegmentDuration): RouteStep[] {
  const steps: RouteStep[] = [];
  let elapsed = 0;
  let origin = from;
  route.forEach((waypoint, segment) => {
    const duration = segmentDurationMs(origin, waypoint);
    const cells = segmentCells(origin, waypoint);
    cells.forEach((cell, index) => {
      steps.push({ cell, atMs: Math.round(elapsed + duration * (index + 1) / cells.length), segment });
    });
    elapsed += duration;
    origin = waypoint;
  });
  return steps;
}
