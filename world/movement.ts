import { PlayerError } from "../player-error";
import {
  isReachable, isValidRoute, isWalkable, MAX_ROUTE_WAYPOINTS, portalAt,
  type Cell, type LineOfSight, type MapGrid, type RouteStep, type SegmentDuration,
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

/** Index of the step a walk settles on at `atMs` (see `settleWalk`); -1 is `from`. */
function settledIndex(walk: TimedWalk, steps: readonly RouteStep[], atMs: number): number {
  // The start of the previous route is not reached yet (it is the end of an earlier step).
  if (atMs < walk.startedAtMs) return -1;
  return Math.min(nextStepIndex(steps, atMs - walk.startedAtMs), steps.length - 1);
}

/** Arrival at step `index` after the walk starts; `from` (-1) counts as a step at 0. */
function stepAtMs(steps: readonly RouteStep[], index: number): number {
  return index < 0 ? 0 : steps[index].atMs;
}

/**
 * Where the walk has got to at `atMs`. The step being crossed counts as already walked, so a new route continues from
 * its end and the client is never pulled back half a cell.
 */
export function settleWalk(walk: TimedWalk, steps: readonly RouteStep[], atMs: number): WalkPoint {
  const index = settledIndex(walk, steps, atMs);
  return { cell: index < 0 ? walk.from : steps[index].cell, atMs: Math.max(atMs, walk.startedAtMs + stepAtMs(steps, index)) };
}

/** The last cell reached and the turning points still ahead at `atMs`, read at the same instant on both sides of a step boundary. */
export function walkProgress(walk: TimedWalk, steps: readonly RouteStep[], atMs: number): { cell: Cell; route: Cell[] } {
  const index = nextStepIndex(steps, atMs - walk.startedAtMs);
  const next = steps[index];
  return { cell: steps[index - 1]?.cell ?? walk.from, route: next ? walk.route.slice(next.segment) : [] };
}

/**
 * What the server knows when a client says where its new walk starts. The client walks before the server hears of it,
 * so its claim is checked against legal speed, allowing `toleranceMs` of network jitter either way.
 */
export interface WalkClaim {
  /** The walk under way and its steps (`routeStepsWith`). */
  walk: TimedWalk;
  steps: readonly RouteStep[];
  /** The previous `WalkStart.leadMs`, 0 for a new player. It survives walks replaced by teleports, take-off and stops. */
  leadMs: number;
  claimedFrom: Cell | undefined;
  nowMs: number;
  toleranceMs: number;
  /** Walking time of a straight segment at the walk's speed; prices a claim beside the walk. */
  segmentDurationMs: SegmentDuration;
}

/**
 * Where a new walk starts, and how far that start is ahead of legal speed: the walker's legal arrival on `start.cell`
 * minus `start.atMs`, never below zero. Pass `leadMs` into the next claim. Every accepted claim starts the walk now,
 * so without it small forward claims would add up into a speed hack.
 */
export interface WalkStart {
  start: WalkPoint;
  leadMs: number;
}

const sameCell = (left: Cell, right: Cell) => left[0] === right[0] && left[1] === right[1];

/**
 * Takes the claimed start, from `nowMs`, when legal speed allows it; otherwise the walk continues from where the server
 * settles it. A claim on the walk (its `from` or a step) may be ahead by up to the tolerance, counted from the step
 * before it so the step being crossed is free, and behind by as long as the walker left that cell up to the tolerance
 * ago. A claim beside the walk must be reachable straight from the settled cell (`besideWalk`) within the tolerance,
 * remaining lead included. Distance gained therefore never exceeds legal speed times elapsed time plus a fixed bound,
 * however many claims are sent: one tolerance and one step ahead, and one more tolerance for a walker that turns back.
 */
function claimedStart(claim: WalkClaim, besideWalk: (from: Cell, cell: Cell) => boolean): WalkStart {
  const { walk, steps, claimedFrom, nowMs, toleranceMs } = claim;
  const legalArrival = (index: number) => walk.startedAtMs + claim.leadMs + stepAtMs(steps, index);
  const accept = (arrivalMs: number): WalkStart => ({ start: { cell: claimedFrom!, atMs: nowMs }, leadMs: Math.max(0, arrivalMs - nowMs) });
  if (claimedFrom) {
    for (let index = -1; index < steps.length; index++) {
      if (!sameCell(index < 0 ? walk.from : steps[index].cell, claimedFrom)) continue;
      const notAhead = index < 0 || legalArrival(index - 1) <= nowMs + toleranceMs;
      const notBehind = index === steps.length - 1 || walk.startedAtMs + steps[index + 1].atMs >= nowMs - toleranceMs;
      if (notAhead && notBehind) return accept(legalArrival(index));
    }
  }
  const index = settledIndex(walk, steps, nowMs);
  const settled = settleWalk(walk, steps, nowMs);
  if (claimedFrom && !sameCell(settled.cell, claimedFrom) && besideWalk(settled.cell, claimedFrom)) {
    const arrivalMs = Math.max(nowMs, legalArrival(index)) + claim.segmentDurationMs(settled.cell, claimedFrom);
    if (arrivalMs <= nowMs + toleranceMs) return accept(arrivalMs);
  }
  return { start: settled, leadMs: Math.max(0, legalArrival(index) - settled.atMs) };
}

/**
 * Where a ground walk starts (see `claimedStart`); a claim beside the walk must be a valid straight segment away. The
 * target must be walkable. Every segment must pass the game's line of sight, with a portal only at the end.
 */
export function groundWalkStart(map: MapGrid, route: readonly Cell[], claim: WalkClaim, lineOfSight: LineOfSight): WalkStart {
  const target = route.at(-1);
  if (target && !isWalkable(map, target)) {
    throw new PlayerError("目标格不可行走，请选择未被阻挡的地面。");
  }
  const result = claimedStart(claim, (from, cell) => isValidRoute(map, from, [cell], lineOfSight));
  if (route.length > 0 && !isValidRoute(map, result.start.cell, route, lineOfSight)) {
    throw new Error("路线穿过障碍或中途经过传送门。");
  }
  return result;
}

export function insideMap(map: MapGrid, [x, y]: Cell): boolean {
  return x >= 0 && y >= 0 && x < map.columns && y < map.rows;
}

/**
 * Where a flight starts (see `claimedStart`). Ground blocks do not matter in the air: the claim and the turning points
 * only have to stay on the map and move.
 */
export function flightStart(map: MapGrid, route: readonly Cell[], claim: WalkClaim): WalkStart {
  const result = claimedStart(claim, (_from, cell) => insideMap(map, cell));
  const start = result.start.cell;
  if (route.length > MAX_ROUTE_WAYPOINTS || !route.every(cell => insideMap(map, cell))
    || route.some((cell, index) => sameCell(cell, index === 0 ? start : route[index - 1]))) {
    throw new PlayerError("飞行路线超出地图范围。");
  }
  return result;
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
