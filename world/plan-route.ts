import { canStep, portalAt, type Cell, type LineOfSight, type MapGrid } from "./grid";

const DIRECTIONS: readonly Cell[] = [
  [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1],
];

/**
 * Stands in for the client in tests and simulation scripts; the server itself never plans routes.
 * Breadth-first over legal steps, then pulled straight into turning points the server accepts.
 * Undefined when unreachable.
 */
export function planRoute(map: MapGrid, start: Cell, goal: Cell, lineOfSight: LineOfSight): Cell[] | undefined {
  const key = ([x, y]: Cell) => y * map.columns + x;
  const previous = new Map<number, Cell>([[key(start), start]]);
  const frontier: Cell[] = [start];
  for (let cursor = 0; cursor < frontier.length && !previous.has(key(goal)); cursor++) {
    const current = frontier[cursor];
    if (cursor > 0 && portalAt(map, current)) continue;
    for (const [dx, dy] of DIRECTIONS) {
      const neighbor: Cell = [current[0] + dx, current[1] + dy];
      if (!previous.has(key(neighbor)) && canStep(map, current, neighbor)) {
        previous.set(key(neighbor), current);
        frontier.push(neighbor);
      }
    }
  }
  if (!previous.has(key(goal))) return undefined;
  const cells: Cell[] = [goal];
  while (key(cells[0]) !== key(start)) cells.unshift(previous.get(key(cells[0]))!);
  const route: Cell[] = [];
  let anchor = 0;
  while (anchor < cells.length - 1) {
    let next = cells.length - 1;
    while (next > anchor + 1 && !lineOfSight(map, cells[anchor], cells[next], goal)) next--;
    route.push(cells[next]);
    anchor = next;
  }
  return route;
}
