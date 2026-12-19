import type { BattleMode, SideId } from "../battle/side";

/**
 * Battle replay recording. The server records every battle in memory; when the battle ends, the ruleset decides
 * whether the replay is uploaded, handed to the client as a local copy, or discarded. A replay stores resolved
 * results (the full event list of each round), so clients play it back without re-simulating; the seed and the
 * orders of both sides are kept for auditing only.
 */

export const REPLAY_FORMAT_VERSION = 1;
/** Server copies are kept for 90 days; favorites never expire (at most 50 per account). */
export const REPLAY_RETENTION_MS = 90 * 24 * 3600 * 1000;
export const REPLAY_FAVORITE_LIMIT = 50;
/** How long a finished replay waits in memory for the client to fetch its local copy. */
export const REPLAY_PICKUP_MS = 30 * 60 * 1000;

export interface ReplayRound<Order, Digest, Unit, Event> {
  round: number;
  /** Orders that took effect this round. */
  orders: Record<SideId, Order[]>;
  /** Dynamic state of every unit at the start of the round. */
  start: Record<string, Digest>;
  /** Full definitions of new units and substitutions that reuse an occupied slot. */
  added: Record<string, Unit>;
  /** All events of the round, unchanged. */
  events: Event[];
  /** Dynamic state of every unit at the end of the round. */
  end: Record<string, Digest>;
}

/** One side of a replay: who played it, who controlled it, and its lineup. */
export interface ReplaySide<Figure = unknown, Controller extends string = string> {
  accountId?: string;
  name: string;
  /** Who controlled the side, in the game's own terms. */
  controller: Controller;
  lineup: string[];
  /** Appearance of the units on the field at the start, in position order. */
  figures?: Figure[];
}

/**
 * A replay file. `BattleMeta` holds the game's extra battle labels (serialized after `activityId`), `InitialMeta` the
 * game's extra opening metadata (serialized after `units`).
 */
export interface ReplayFile<Unit = unknown, Event = unknown, Order = unknown, Digest = unknown,
  Outcome extends { winner: string; reason: string } = { winner: string; reason: string }, Category extends string = string, Figure = unknown,
  BattleMeta extends object = Record<string, unknown>, InitialMeta extends object = Record<string, unknown>, Controller extends string = string> {
  /** Format name chosen by the game. */
  format: string;
  formatVersion: typeof REPLAY_FORMAT_VERSION;
  replayId: string;
  recordedAt: string;
  build: { server: string | null };
  battle: {
    battleId: string;
    mode: BattleMode;
    category: Category;
    activityId?: string;
    seed: string;
    playerSide: SideId;
    accountIds: Partial<Record<SideId, string>>;
    startedAtMs: number;
    finishedAtMs: number;
    sides: Record<SideId, ReplaySide<Figure, Controller>>;
  } & BattleMeta;
  /** Opening: full definitions of all units plus ruleset metadata. */
  initial: { units: Record<string, Unit> } & InitialMeta;
  /** Events produced on entry, before the first round. */
  entryEvents: Event[];
  rounds: ReplayRound<Order, Digest, Unit, Event>[];
  /** Events produced outside round resolution after the first round, in order. */
  tailEvents: Event[];
  result: Outcome | null;
}

export interface ReplayDecision {
  /** Upload to the server. */
  upload: boolean;
  /** Hand a local copy to the client. */
  local: boolean;
  reason: string;
}

export interface FinishedReplay<File = ReplayFile> {
  replay: File;
  decision: ReplayDecision;
  won: boolean;
}

/** Classification labels supplied by whoever started the battle, read back by the ruleset's verdict. */
export type ReplayHint = Record<string, string | undefined>;

/** In-memory recorder, attached to a session object. */
interface Recorder {
  initial: { units: Record<string, unknown> } | null;
  entryEvents: unknown[];
  rounds: ReplayRound<unknown, unknown, unknown, unknown>[];
  tailEvents: unknown[];
  seen: Set<string>;
  inRound: boolean;
  savedBy: Set<string>;
  hint: ReplayHint;
  finished: boolean;
}

const recorders = new WeakMap<object, Recorder>();

/** Read the settled prefix for a broadcast. The caller decides which games and fields are public. */
export function recordedRounds(session: object) {
  const { initial, rounds } = recorderFor(session);
  return { initial, rounds: rounds as readonly ReplayRound<unknown, unknown, unknown, unknown>[] };
}

function recorderFor(session: object): Recorder {
  let recorder = recorders.get(session);
  if (!recorder) {
    recorder = { initial: null, entryEvents: [], rounds: [], tailEvents: [], seen: new Set(), inRound: false, savedBy: new Set(), hint: {}, finished: false };
    recorders.set(session, recorder);
  }
  return recorder;
}

/** Side channel of event recording: events outside round resolution go to entry events before the first round, tail events after. */
export function tapReplayEvents(session: object, events: readonly unknown[]): void {
  const recorder = recorderFor(session);
  if (recorder.inRound || recorder.finished || events.length === 0) return;
  (recorder.rounds.length === 0 ? recorder.entryEvents : recorder.tailEvents).push(...structuredClone(events as unknown[]));
}

/** Build one settled round for either the session recorder or an external match producer. */
export function buildReplayRound<State, Unit extends { id: string }, Order, Event, Digest>(
  seen: Set<string>,
  opening: State & { round: number; units: Record<string, Unit> },
  nextState: State & { units: Record<string, Unit> },
  events: readonly Event[],
  orders: Record<SideId, Order[]>,
  digest: (state: State) => Record<string, Digest>,
  substitutions: readonly string[] = [],
): ReplayRound<Order, Digest, Unit, Event> {
  const added: Record<string, Unit> = {};
  for (const state of [opening, nextState]) for (const unit of Object.values(state.units)) {
    if (!seen.has(unit.id)) added[unit.id] = structuredClone(unit);
    seen.add(unit.id);
  }
  for (const id of substitutions) if (nextState.units[id]) added[id] = structuredClone(nextState.units[id]);
  return {
    round: opening.round, orders: structuredClone(orders), start: digest(opening), added,
    events: structuredClone([...events]), end: digest(nextState),
  };
}

/**
 * Called during round resolution, before the session state is replaced by the resolved state. `opening` is the full
 * state at the start of the round; the opening of the replay is taken from the first recorded round.
 */
export function recordReplayRound<State extends { round: number; units: Record<string, { id: string }> }, Order, Digest>(
  session: object,
  opening: State,
  nextState: State,
  events: readonly unknown[],
  orders: Record<SideId, Order[]>,
  meta: () => object,
  digest: (state: State) => Record<string, Digest>,
  substitutions: readonly string[] = [],
): void {
  const recorder = recorderFor(session);
  if (recorder.finished) return;
  if (!recorder.initial) {
    recorder.initial = { units: structuredClone(opening.units), ...structuredClone(meta()) };
    for (const id of Object.keys(opening.units)) recorder.seen.add(id);
  }
  recorder.rounds.push(buildReplayRound(recorder.seen, opening, nextState, events, orders, digest, substitutions));
}

/** A participant ticks or unticks "save replay" during the battle. */
export function markReplaySave(session: object, accountId: string, save: boolean): void {
  const recorder = recorderFor(session);
  if (save) recorder.savedBy.add(accountId); else recorder.savedBy.delete(accountId);
}

export function replaySavedBy(session: object): string[] {
  return [...recorderFor(session).savedBy];
}

/** Classification supplied by whoever started the battle. */
export function tagReplay(session: object, hint: ReplayHint): void {
  Object.assign(recorderFor(session).hint, hint);
}

/** Events received while a round is being resolved are recorded by `recordReplayRound`, not by the side channel. */
export function setReplayInRound(session: object, inRound: boolean): void {
  recorderFor(session).inRound = inRound;
}

export interface ReplayBattleInfo<Outcome> {
  battleId: string;
  mode: BattleMode;
  activityId?: string;
  seed: string;
  playerSide: SideId;
  accountIds: Partial<Record<SideId, string>>;
  startedAtMs: number;
  finishedAtMs: number;
  outcome: Outcome | null;
}

/** What the ruleset decides about a finished recording. */
export interface ReplayVerdict<Category extends string, Figure, Controller extends string = string> {
  category: Category;
  /** Extra battle labels, serialized after `activityId`. */
  battleMeta: object;
  won: boolean;
  sides: Record<SideId, ReplaySide<Figure, Controller>>;
  decision: ReplayDecision;
}

/** Called once when the battle really ends: assembles the replay file and applies the ruleset's verdict. */
export function finishReplay<File extends ReplayFile<unknown, unknown, unknown, unknown, Outcome, Category, Figure, object, object, Controller>,
  Outcome extends { winner: string; reason: string }, Category extends string, Figure, Controller extends string = string>(
  session: object,
  info: ReplayBattleInfo<Outcome>,
  replayId: string,
  file: { format: string; serverBuild: () => string | null },
  judge: (recorded: { units: File["initial"]["units"]; hint: ReplayHint; savedByPlayer: boolean }) => ReplayVerdict<Category, Figure, Controller>,
): FinishedReplay<File> | null {
  const recorder = recorderFor(session);
  if (recorder.finished) return null;
  recorder.finished = true;
  if (!recorder.initial) return null; // No round was resolved: nothing to play back.
  const { category, battleMeta, won, sides, decision } = judge({
    units: recorder.initial.units as File["initial"]["units"], hint: recorder.hint, savedByPlayer: recorder.savedBy.size > 0,
  });
  const replay = {
    format: file.format,
    formatVersion: REPLAY_FORMAT_VERSION,
    replayId,
    recordedAt: new Date(info.finishedAtMs).toISOString(),
    build: { server: file.serverBuild() },
    battle: {
      battleId: info.battleId, mode: info.mode, category, ...(info.activityId ? { activityId: info.activityId } : {}), ...battleMeta,
      seed: info.seed, playerSide: info.playerSide, accountIds: { ...info.accountIds }, startedAtMs: info.startedAtMs, finishedAtMs: info.finishedAtMs,
      sides,
    },
    initial: recorder.initial,
    entryEvents: recorder.entryEvents,
    rounds: recorder.rounds,
    tailEvents: recorder.tailEvents,
    result: info.outcome ? structuredClone(info.outcome) : null,
  } as unknown as File;
  return { replay, decision, won };
}

/** Search text of a replay: names and lineups of both sides. */
export function replaySearchText(replay: Pick<ReplayFile, "battle">): string {
  return Object.values(replay.battle.sides).flatMap(side => [side.name, ...side.lineup]).join(" ").toLowerCase();
}
