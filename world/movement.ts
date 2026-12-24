import { PlayerError } from "../player-error";
import {
  isReachable, isValidRoute, isWalkable, MAX_ROUTE_WAYPOINTS, portalAt,
  type Cell, type LineOfSight, type MapGrid, type RouteStep,
} from "wego-engine/world/grid";

/**
 * A walk timed by the server clock: the client sends the turning points, the server expands them into steps once
 * (`routeStepsWith`) and answers every later position question from those steps and the clock.
 */
export interface TimedWalk {
  from: Cell;
  /** Turning points after `from`. */
  route: readonly Cell[];
  startedAtMs: number;
}

/** Where a walk starts or settles: a cell and the moment the walker stands on it. */
export interface WalkPoint {
  cell: Cell;
  atMs: number;
}

/** Index of the first step not yet reached `elapsedMs` after the walk started (binary search over arrival times). */
export function nextStepIndex(steps: readonly RouteStep[], elapsedMs: number): number {
  let lo = 0;
  let hi = steps.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (steps[mid].atMs <= elapsedMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Where the walk has got to at `atMs`. The step being crossed counts as already walked, so a new route continues from
 * its end and the client is never pulled back half a cell.
 */
export function settleWalk(walk: TimedWalk, steps: readonly RouteStep[], atMs: number): WalkPoint {
  // The start of the previous route is not reached yet (it is the end of an earlier step).
  if (atMs < walk.startedAtMs) return { cell: walk.from, atMs: walk.startedAtMs };
  const index = nextStepIndex(steps, atMs - walk.startedAtMs);
  const next = steps[index];
  if (next) return { cell: next.cell, atMs: walk.startedAtMs + next.atMs };
  return { cell: steps[index - 1]?.cell ?? walk.from, atMs };
}

/** The last cell reached and the turning points still ahead at `atMs`, read at the same instant on both sides of a step boundary. */
export function walkProgress(walk: TimedWalk, steps: readonly RouteStep[], atMs: number): { cell: Cell; route: Cell[] } {
  const index = nextStepIndex(steps, atMs - walk.startedAtMs);
  const next = steps[index];
  return { cell: steps[index - 1]?.cell ?? walk.from, route: next ? walk.route.slice(next.segment) : [] };
}

/**
 * Where a ground walk starts. The target must be walkable. The client's claimed start is taken, from `nowMs`, whenever
 * the ground connects it with the server's settled cell; otherwise the walk continues from `settled`. Every segment must
 * pass the game's line of sight, with a portal only at the end.
 */
export function groundWalkStart(
  map: MapGrid, route: readonly Cell[], settled: WalkPoint, claimedFrom: Cell | undefined, nowMs: number, lineOfSight: LineOfSight,
): WalkPoint {
  const target = route.at(-1);
  if (target && !isWalkable(map, target)) {
    throw new PlayerError("目标格不可行走，请选择未被阻挡的地面。");
  }
  const start = claimedFrom && isReachable(map, settled.cell, claimedFrom) ? { cell: claimedFrom, atMs: nowMs } : settled;
  if (route.length > 0 && !isValidRoute(map, start.cell, route, lineOfSight)) {
    throw new Error("路线穿过障碍或中途经过传送门。");
  }
  return start;
}

export function insideMap(map: MapGrid, [x, y]: Cell): boolean {
  return x >= 0 && y >= 0 && x < map.columns && y < map.rows;
}

/** Where a flight starts. Ground blocks do not matter in the air: turning points only have to stay on the map and move. */
export function flightStart(map: MapGrid, route: readonly Cell[], settled: WalkPoint, claimedFrom: Cell | undefined, nowMs: number): WalkPoint {
  const start = claimedFrom && insideMap(map, claimedFrom) ? { cell: claimedFrom, atMs: nowMs } : settled;
  if (route.length > MAX_ROUTE_WAYPOINTS || !route.every(cell => insideMap(map, cell))
    || route.some((cell, index) => { const previous = index === 0 ? start.cell : route[index - 1]; return cell[0] === previous[0] && cell[1] === previous[1]; })) {
    throw new PlayerError("飞行路线超出地图范围。");
  }
  return start;
}

/** Arriving without walking time (AI accounts): the target must be walkable and connected by ground to `from`. */
export function assertGroundArrival(map: MapGrid, from: Cell, target: Cell): void {
  if (!isWalkable(map, target)) {
    throw new PlayerError("目标格不可行走，请选择未被阻挡的地面。");
  }
  if (!isReachable(map, from, target)) {
    throw new PlayerError("这里与当前位置没有地面通路。");
  }
}

/** The walkable, non-portal cell nearest to `cell` in straight-line distance; the first found wins a tie. */
export function landingCell(map: MapGrid, cell: Cell): Cell {
  let best: Cell | undefined;
  let bestDistance = Infinity;
  for (let y = 0; y < map.rows; y++) {
    for (let x = 0; x < map.columns; x++) {
      const distance = (x - cell[0]) ** 2 + (y - cell[1]) ** 2;
      if (distance >= bestDistance || !isWalkable(map, [x, y]) || portalAt(map, [x, y])) continue;
      best = [x, y];
      bestDistance = distance;
    }
  }
  if (!best) throw new PlayerError("这张地图没有可以降落的地面。");
  return best;
}
