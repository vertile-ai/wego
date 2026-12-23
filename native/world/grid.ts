import type { Cell, MapGrid } from "../../world/grid";
import { mapHandle } from "./map-handle";

export {
  canStep, isValidRoute, isWalkable, MAX_ROUTE_WAYPOINTS, overlayDynamicBlocks, portalAt, portalAtPosition, portalOnRoute,
  routeStepsWith, segmentCells, supercoverCells,
  type Cell, type LineOfSight, type MapGrid, type MapPortal, type RouteStep, type SegmentDuration,
} from "../../world/grid";

/**
 * Native grid: the same exports as `world/grid.ts`. Per-cell predicates and callback-based helpers are the
 * TypeScript ones; connected regions, the main area and the default line of sight run in Rust. Cells must be
 * integers.
 */

/** Default line of sight: every supercover cell walkable, and a portal cell only as the goal. */
export function hasLineOfSight(map: MapGrid, from: Cell, to: Cell, goal: Cell): boolean {
  return mapHandle(map).hasLineOfSight(from[0], from[1], to[0], to[1], goal[0], goal[1]);
}

/**
 * A cell a walk can start from: on the main ground, or one client route-planning step away from it.
 * From a portal center or a dead end sealed by portal-ring cells, the client cannot plan any route.
 */
export function isStandable(map: MapGrid, cell: Cell, cellSize: number): boolean {
  return mapHandle(map).isStandable(cell[0], cell[1], cellSize);
}

/** The standable cell nearest to `cell`, searching outward ring by ring. */
export function nearestStandableCell(map: MapGrid, cell: Cell, cellSize: number): Cell {
  const found = mapHandle(map).nearestStandable(cell[0], cell[1], cellSize);
  if (!found) throw new Error(`地图「${map.name}」没有可站立的格子。`);
  return [found[0], found[1]];
}

/** Whether `to` can be walked to from `from` on this map, without searching for the route. */
export function isReachable(map: MapGrid, from: Cell, to: Cell): boolean {
  return mapHandle(map).isReachable(from[0], from[1], to[0], to[1]);
}
