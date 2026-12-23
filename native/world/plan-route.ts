import type { Cell, LineOfSight, MapGrid } from "../../world/grid";
import { mapHandle } from "./map-handle";

/**
 * Stands in for the client in tests and simulation scripts; the server itself never plans routes.
 * Breadth-first over legal steps (in Rust, with the TypeScript neighbour order and tie-breaking), then pulled
 * straight into turning points the server accepts with the given line of sight. Undefined when unreachable.
 */
export function planRoute(map: MapGrid, start: Cell, goal: Cell, lineOfSight: LineOfSight): Cell[] | undefined {
  const flat = mapHandle(map).routeCells(start[0], start[1], goal[0], goal[1]);
  if (!flat) return undefined;
  const cells: Cell[] = [];
  for (let index = 0; index < flat.length; index += 2) cells.push([flat[index], flat[index + 1]]);
  cells[0] = start;
  cells[cells.length - 1] = goal;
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
