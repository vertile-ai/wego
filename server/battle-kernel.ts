import { randomUUID } from "node:crypto";
import { PlayerError } from "../player-error";
import { serverSchedule } from "../runtime";
import type { BattleMode, SideId } from "../battle/side";
import {
  markReplaySave as markRecorderSave, recordReplayRound, setReplayInRound, tagReplay as tagRecorder, tapReplayEvents,
  REPLAY_PICKUP_MS, type ReplayDecision, type ReplayHint,
} from "./replay-recorder";

/**
 * Battle lifecycle kernel: the session registry, planning and presentation phases with their deadlines, order
 * submission and command history, round resolution skeleton, listeners, spectating, battle history persistence and
 * the replay hand-off. Everything about the game itself (orders, resolution, settlement, views) comes from a ruleset.
 */

export const BATTLE_HISTORY_RETENTION_MS = 10 * 24 * 60 * 60 * 1000;

export type BattlePhase = "planning" | "presenting" | "finished";

export interface BattleCommandHistory<Order> {
  round: number;
  side: SideId;
  accountId?: string;
  source: "player" | "timeout" | "server";
  acceptedAtMs: number;
  submittedOrders: Order[] | null;
  effectiveOrders: Order[];
  resolvedAtMs: number | null;
}

export interface BattleHistoryRecord<View, Order> {
  battleId: string;
  mode: BattleMode;
  round: number;
  phase: BattlePhase;
  accountIds: Partial<Record<SideId, string>>;
  startedAtMs: number;
  updatedAtMs: number;
  finishedAtMs: number | null;
  snapshots: Record<SideId, View>;
  /** Only commands accepted or resolved since the previous publication. */
  commands: BattleCommandHistory<Order>[];
}

/** Session fields owned by the kernel. A ruleset extends this interface with its own fields. */
export interface KernelSession<State extends { round: number }, Order, Event extends { round: number }, Outcome> {
  battleId: string;
  mode: BattleMode;
  startedAtMs: number;
  finishedAtMs: number | null;
  commandHistory: BattleCommandHistory<Order>[];
  accessTokens?: Record<SideId, string>;
  state: State;
  /** Only the most recently resolved round and later events are kept. */
  events: Event[];
  outcome: Outcome | null;
  playerSide: SideId;
  opponentSide: SideId;
  playerOrders: Order[];
  opponentOrders: Order[];
  playerFinished: boolean;
  opponentFinished: boolean;
  planningDeadlineMs: number;
  planningDurationSeconds: number;
  presentationDeadlineMs: number;
  awaitingPresentation: boolean;
  accountIds: Partial<Record<SideId, string>>;
  /** Whether each side is controlled by an AI account. */
  aiSides: Partial<Record<SideId, boolean>>;
  presentedSides: Set<SideId>;
}

export type AnyKernelSession = KernelSession<any, any, any, any>;
type StateOf<Session extends AnyKernelSession> = Session["state"];
type OrderOf<Session extends AnyKernelSession> = Session["playerOrders"][number];
type EventOf<Session extends AnyKernelSession> = Session["events"][number];
type OutcomeOf<Session extends AnyKernelSession> = NonNullable<Session["outcome"]>;

/** Games supply the initial state and their own fields. The kernel owns the clock and order lifecycle. */
type SessionStart<S extends AnyKernelSession> = Omit<S, keyof AnyKernelSession>
  & Pick<S, "mode" | "state" | "playerSide" | "planningDurationSeconds" | "startedAtMs">
  & { accountId?: string; ai?: boolean; entryEvents?: EventOf<S>[] };

/** Fields of a view the kernel reads or sets. */
export interface KernelView {
  phase: BattlePhase;
  events: readonly unknown[];
  ignoredOrderActorIds?: string[];
}

/** Fields of a finished replay the kernel reads. */
export interface KernelFinishedReplay {
  replay: { battle: { accountIds: Partial<Record<SideId, string>> } };
  decision: ReplayDecision;
}

/** Orders of both sides after locking; a ruleset may carry extra data from locking to resolution. */
export interface LockedRound<Order> {
  playerOrders: Order[];
  opponentOrders: Order[];
}

export interface BattleRuleset<Session extends AnyKernelSession, View extends KernelView, Locked extends LockedRound<OrderOf<Session>>,
  Finished extends KernelFinishedReplay> {
  /**
   * Snapshot for a participant viewing from `side`. One publication shares the same object between battle history,
   * listeners and the reply, so consumers must treat it as read-only.
   */
  view(session: Session, nowMs: number, side: SideId): View;
  /** Read-only snapshot for a spectator following `side`. */
  spectatorView(session: Session, nowMs: number, side: SideId): View;
  /**
   * Parses and validates orders submitted by `side`, completes them with automatic orders, and stores changed
   * automatic rules. Throws to reject the submission.
   */
  acceptOrders(session: Session, side: SideId, orders: unknown, autoBattleRules: unknown): {
    submitted: OrderOf<Session>[];
    effective: OrderOf<Session>[];
    ignoredActorIds: string[];
  };
  /** Orders used for a side that did not submit before the planning deadline. */
  timeoutOrders(session: Session, side: SideId): OrderOf<Session>[];
  /** Locks the orders of both sides for resolution; player side orders are the given ones. */
  lockRound(session: Session, playerOrders: OrderOf<Session>[]): Locked;
  /** Resolves one round, including any ruleset outcome overrides. Must not replace `session.state`. */
  resolveRound(session: Session, locked: Locked, currentTime: number): {
    nextState: StateOf<Session>;
    events: EventOf<Session>[];
    outcome: OutcomeOf<Session> | null;
  };
  /** Called for every batch of recorded events, after the replay side channel and before old events are dropped. */
  onEventsRecorded(session: Session, events: readonly EventOf<Session>[]): void;
  /**
   * Settlement after a resolved round. May clear `session.outcome` to continue the battle and may replace
   * `session.state` (for example when the game continues the battle with a new state); the kernel reads both again afterwards.
   */
  settle(session: Session, currentTime: number): void;
  /** Runs after settlement and the replay hand-off, before the next round is planned. */
  afterRound(session: Session): void;
  /** Orders of the server-controlled side for the new round (pve only). */
  planServerOrders(session: Session): OrderOf<Session>[];
  /** How long clients get to present a round's events. */
  presentationDurationMs(events: readonly EventOf<Session>[]): number;
  replay: {
    /** Dynamic state of every unit, recorded at the start and end of each round. */
    digest(state: StateOf<Session>): Record<string, unknown>;
    /** Metadata stored next to the opening units. */
    initialMeta(session: Session): object;
    /** IDs whose occupants changed during this round, even if the slot was already recorded. */
    substitutions?(events: readonly EventOf<Session>[]): readonly string[];
    /** Assembles the finished replay and its decision; null when there is nothing to keep. */
    finish(session: Session): Finished | null;
    /** Whether a participant ticking "save" after the battle ended still gets a local copy of this finished replay. */
    allowsLateLocalSave(finished: Finished): boolean;
  };
}

export interface BattleKernelOptions<Session extends AnyKernelSession, View, Finished> {
  persistHistory?: (record: BattleHistoryRecord<View, OrderOf<Session>>) => Promise<void>;
  onHistoryPersistenceError?: (error: unknown, battleId: string) => void;
  /** Notified when an account enters or leaves an active battle. */
  onActiveBattleChange?: (accountId: string) => void;
  /** Receives replays whose decision is to upload. */
  persistReplay?: (finished: Finished) => Promise<void>;
  onReplayPersistenceError?: (error: unknown, battleId: string) => void;
  onReplayFinished?: (finished: Finished) => void;
  onResolvedEvents?: (events: EventOf<Session>[]) => void;
}

export function isAiOnly(session: Pick<AnyKernelSession, "mode" | "aiSides">): boolean {
  if (session.mode === "pve") {
    return session.aiSides.ours === true || session.aiSides.enemy === true;
  }
  return session.aiSides.ours === true && session.aiSides.enemy === true;
}

export function isWaitingForPvpOpponent(session: Pick<AnyKernelSession, "mode" | "playerSide" | "opponentSide" | "accountIds">): boolean {
  return session.mode === "pvp"
    && session.accountIds[session.playerSide] !== undefined
    && session.accountIds[session.opponentSide] === undefined;
}

export function createBattleKernel<Session extends AnyKernelSession, View extends KernelView, Locked extends LockedRound<OrderOf<Session>>,
  Finished extends KernelFinishedReplay>(
  ruleset: BattleRuleset<Session, View, Locked, Finished>,
  options: BattleKernelOptions<Session, View, Finished>,
  now: () => number,
) {
  type Order = OrderOf<Session>;
  type Event = EventOf<Session>;
  const sessions = new Map<string, Session>();
  const timers = new Map<string, () => void>();
  const listeners = new Map<string, Set<{ side: SideId; spectator?: true; notify: (snapshot: View) => void }>>();
  /** Account to its active battle; updated only on publish and account binding. */
  const activeBattles = new Map<string, string>();
  const spectators = new Map<string, { battleId: string; side: SideId }>();
  const historyWrites = new Map<string, Promise<void>>();
  const changedCommands = new WeakMap<Session, Set<BattleCommandHistory<Order>>>();
  /** Views of the latest publication, shared by history, listeners and the reply to the publishing request. */
  const publishedViews = new WeakMap<Session, { atMs: number; views: Partial<Record<SideId, View>> }>();
  /** Finished replays wait in memory for a while so clients can fetch the local copy or tick "save". */
  const finishedReplays = new Map<string, { finished: Finished; expiresAtMs: number }>();
  const replayWrites = new Map<string, Promise<void>>();

  function createSession(input: SessionStart<Session>): Session {
    const { accountId, ai = false, entryEvents, ...game } = input;
    const { mode, playerSide, startedAtMs, planningDurationSeconds } = input;
    const session = {
      ...game, battleId: `battle-${randomUUID()}`, finishedAtMs: null, commandHistory: [],
      ...(mode === "pvp" ? { accessTokens: { ours: randomUUID(), enemy: randomUUID() } } : {}),
      events: [], outcome: null, opponentSide: playerSide === "ours" ? "enemy" : "ours",
      playerOrders: [], opponentOrders: [], playerFinished: false, opponentFinished: mode === "pve",
      planningDeadlineMs: mode === "pvp" && accountId !== undefined ? 0 : startedAtMs + planningDurationSeconds * 1000,
      awaitingPresentation: false, presentationDeadlineMs: 0, presentedSides: new Set<SideId>(),
      accountIds: accountId === undefined ? {} : { [playerSide]: accountId }, aiSides: { [playerSide]: ai },
    } as Session;
    if (mode === "pve") {
      session.opponentOrders = ruleset.planServerOrders(session);
      recordPendingServerCommand(session, session.opponentSide, session.opponentOrders, startedAtMs);
    }
    if (entryEvents) recordEvents(session, entryEvents);
    sessions.set(session.battleId, session);
    queueHistoryWrite(session);
    armTimer(session);
    reportActiveBattle(session);
    return session;
  }

  /** The battle really ended (not when the game continues the battle with a new state): finalize the replay, then upload it or keep it for pickup. */
  function completeReplay(session: Session): void {
    const finished = ruleset.replay.finish(session);
    if (!finished) return;
    const time = now();
    for (const [id, entry] of finishedReplays) if (entry.expiresAtMs <= time) finishedReplays.delete(id);
    finishedReplays.set(session.battleId, { finished, expiresAtMs: time + REPLAY_PICKUP_MS });
    options.onReplayFinished?.(finished);
    if (!finished.decision.upload || !options.persistReplay) return;
    const write = options.persistReplay(finished).catch((error) => {
      if (options.onReplayPersistenceError) options.onReplayPersistenceError(error, session.battleId);
      else console.error(`replay ${session.battleId} was not saved`, error);
    });
    replayWrites.set(session.battleId, write);
    void write.finally(() => { if (replayWrites.get(session.battleId) === write) replayWrites.delete(session.battleId); });
  }

  function markReplaySave(battleId: string, accountId: string, save: boolean): boolean {
    const session = sessions.get(battleId);
    const pending = finishedReplays.get(battleId);
    const accountIds = session ? Object.values(session.accountIds) : Object.values(pending?.finished.replay.battle.accountIds ?? {});
    if (!accountIds.includes(accountId)) return false;
    if (pending) {
      // Ticked after the end: the replay is final, only the local copy flag changes.
      if (save && ruleset.replay.allowsLateLocalSave(pending.finished)) pending.finished.decision.local = true;
      return true;
    }
    if (session) markRecorderSave(session, accountId, save);
    return Boolean(session);
  }

  function tagReplay(battleId: string, hint: ReplayHint): void {
    const session = sessions.get(battleId);
    if (session) tagRecorder(session, hint);
  }

  function takeLocalReplay(battleId: string, accountId: string): Finished | undefined {
    const entry = finishedReplays.get(battleId);
    if (!entry || entry.expiresAtMs <= now()) return undefined;
    if (!entry.finished.decision.local || !Object.values(entry.finished.replay.battle.accountIds).includes(accountId)) return undefined;
    return entry.finished;
  }

  async function flushReplays(): Promise<void> {
    while (replayWrites.size > 0) await Promise.allSettled([...replayWrites.values()]);
  }

  function get(battleId: string, accessToken?: string): View | undefined {
    const session = sessions.get(battleId);
    if (!session) {
      return undefined;
    }
    const side = viewerSide(session, accessToken);
    advanceDue(session, now());
    return ruleset.view(session, now(), side);
  }

  function finishPlanning(
    battleId: string,
    orders: unknown = [],
    autoBattleRules?: unknown,
    planningRound?: number,
    accessToken?: string,
  ): View | undefined {
    const session = sessions.get(battleId);
    if (!session) {
      return undefined;
    }
    const side = viewerSide(session, accessToken);
    advanceDue(session, now());

    // A pvp battle started by a real account waits for the second account; the host's orders are not locked before that.
    if (isWaitingForPvpOpponent(session)) {
      throw new Error("第二个 PVP 账号必须先加入，才能开始布置指令。");
    }

    if (session.awaitingPresentation) {
      return ruleset.view(session, now(), side);
    }

    // A late request for an earlier round only gets the current snapshot and never advances a new round.
    if (planningRound !== undefined && planningRound !== session.state.round) {
      return ruleset.view(session, now(), side);
    }

    if (session.outcome) {
      return ruleset.view(session, now(), side);
    }

    const currentTime = now();
    if (side === session.playerSide ? session.playerFinished : session.opponentFinished) {
      return ruleset.view(session, currentTime, side);
    }
    const { submitted: submittedOrders, effective: completedOrders, ignoredActorIds } = ruleset.acceptOrders(session, side, orders, autoBattleRules);
    appendCommand(session, {
      round: session.state.round,
      side,
      ...(session.accountIds[side] === undefined ? {} : { accountId: session.accountIds[side] }),
      source: "player",
      acceptedAtMs: currentTime,
      submittedOrders: structuredClone(submittedOrders),
      effectiveOrders: structuredClone(completedOrders),
      resolvedAtMs: null,
    });
    if (side === session.playerSide) {
      session.playerOrders = completedOrders;
      session.playerFinished = true;
    } else {
      session.opponentOrders = completedOrders;
      session.opponentFinished = true;
    }
    if (session.playerFinished && session.opponentFinished) {
      resolveSession(session, session.playerOrders, currentTime);
      armTimer(session);
    }
    publish(session, currentTime);

    const snapshot = publishedView(session, side);
    return ignoredActorIds.length ? { ...snapshot, ignoredOrderActorIds: ignoredActorIds } : snapshot;
  }

  function completePresentation(battleId: string, presentedRound?: number, accessToken?: string): View | undefined {
    const session = sessions.get(battleId);
    if (!session) {
      return undefined;
    }
    const side = viewerSide(session, accessToken);
    advanceDue(session, now());
    if (!session.awaitingPresentation || (presentedRound !== undefined && presentedRound !== session.state.round)) {
      return ruleset.view(session, now(), side);
    }

    session.presentedSides.add(side);
    if (session.mode === "pve" || session.presentedSides.size === 2) {
      finishPresentation(session, now());
      armTimer(session);
    }
    publish(session, now());
    return publishedView(session, side);
  }

  function subscribe(battleId: string, listener: (snapshot: View) => void, accessToken?: string): () => void {
    const session = sessions.get(battleId);
    if (!session) throw new Error("找不到这场战斗。");
    const entry = { side: viewerSide(session, accessToken), notify: listener };
    const battleListeners = listeners.get(battleId) ?? new Set();
    battleListeners.add(entry);
    listeners.set(battleId, battleListeners);
    return () => battleListeners.delete(entry);
  }

  function current(accountId: string) {
    const session = [...sessions.values()].reverse().find((entry) => Object.values(entry.accountIds).includes(accountId));
    if (!session) return undefined;
    const side = session.accountIds.ours === accountId ? "ours" : "enemy";
    const accessToken = session.accessTokens?.[side];
    return { snapshot: get(session.battleId, accessToken)!, accessToken };
  }

  function trackChange(session: Session, command: BattleCommandHistory<Order>): void {
    if (!options.persistHistory) return;
    let changed = changedCommands.get(session);
    if (!changed) changedCommands.set(session, changed = new Set());
    changed.add(command);
  }

  function appendCommand(session: Session, command: BattleCommandHistory<Order>): void {
    session.commandHistory.push(command);
    trackChange(session, command);
  }

  function markCommandResolved(
    session: Session,
    side: SideId,
    source: BattleCommandHistory<Order>["source"],
    effectiveOrders: Order[],
    resolvedAtMs: number,
  ): void {
    const round = session.state.round;
    for (let i = session.commandHistory.length - 1; i >= 0; i--) {
      const existing = session.commandHistory[i]!;
      if (existing.round !== round) break;
      if (existing.side !== side) continue;
      existing.effectiveOrders = structuredClone(effectiveOrders);
      existing.resolvedAtMs = resolvedAtMs;
      trackChange(session, existing);
      return;
    }
    appendCommand(session, {
      round,
      side,
      ...(session.accountIds[side] === undefined ? {} : { accountId: session.accountIds[side] }),
      source,
      acceptedAtMs: resolvedAtMs,
      submittedOrders: null,
      effectiveOrders: structuredClone(effectiveOrders),
      resolvedAtMs,
    });
  }

  function recordPendingServerCommand(
    session: Session,
    side: SideId,
    effectiveOrders: Order[],
    acceptedAtMs: number,
  ): void {
    appendCommand(session, {
      round: session.state.round,
      side,
      ...(session.accountIds[side] === undefined ? {} : { accountId: session.accountIds[side] }),
      source: "server",
      acceptedAtMs,
      submittedOrders: null,
      effectiveOrders: structuredClone(effectiveOrders),
      resolvedAtMs: null,
    });
  }

  function queueHistoryWrite(session: Session, view = (side: SideId) => ruleset.view(session, now(), side)): void {
    if (!options.persistHistory) return;
    const updatedAtMs = now();
    // History stores state and commands only; round events are not written.
    const snapshots: Record<SideId, View> = {
      ours: { ...view("ours"), events: [] },
      enemy: { ...view("enemy"), events: [] },
    };
    // Snapshot before queueing: a pending command can be resolved before this write reaches Postgres.
    const changed = changedCommands.get(session);
    const record: BattleHistoryRecord<View, Order> = {
      battleId: session.battleId,
      mode: session.mode,
      round: session.state.round,
      phase: snapshots.ours.phase,
      accountIds: { ...session.accountIds },
      startedAtMs: session.startedAtMs,
      updatedAtMs,
      finishedAtMs: session.finishedAtMs,
      snapshots,
      commands: changed ? structuredClone([...changed]) : [],
    };
    changed?.clear();
    const previous = historyWrites.get(session.battleId) ?? Promise.resolve();
    const write = previous.catch(() => undefined).then(() => options.persistHistory!(record));
    historyWrites.set(session.battleId, write);
    void write.then(
      () => { if (historyWrites.get(session.battleId) === write) historyWrites.delete(session.battleId); },
      (error: unknown) => {
        if (historyWrites.get(session.battleId) === write) historyWrites.delete(session.battleId);
        options.onHistoryPersistenceError?.(error, session.battleId);
      },
    );
  }

  async function flushHistory(): Promise<void> {
    while (historyWrites.size > 0) {
      const pending = [...historyWrites.values()];
      const results = await Promise.allSettled(pending);
      const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failure) throw failure.reason;
    }
  }

  function shiftClock(ms: number): void {
    for (const session of sessions.values()) {
      if (session.planningDeadlineMs > 0) session.planningDeadlineMs += ms;
      if (session.presentationDeadlineMs > 0) session.presentationDeadlineMs += ms;
      if (session.finishedAtMs !== null) session.finishedAtMs += ms;
      armTimer(session);
    }
  }

  /** The view of `side` in the latest publication, built on first use. */
  function publishedView(session: Session, side: SideId): View {
    const { atMs, views } = publishedViews.get(session)!;
    return views[side] ??= ruleset.view(session, atMs, side);
  }

  function publish(session: Session, currentTime: number): void {
    publishedViews.set(session, { atMs: currentTime, views: {} });
    queueHistoryWrite(session, side => publishedView(session, side));
    for (const listener of listeners.get(session.battleId) ?? []) {
      listener.notify(listener.spectator
        ? ruleset.spectatorView(session, currentTime, listener.side)
        : publishedView(session, listener.side));
    }
    reportActiveBattle(session);
  }

  /** A battle ends when both sides have presented the last round (or presentation timed out), matching the finished phase. */
  function reportActiveBattle(session: Session): void {
    const active = !(session.outcome && !session.awaitingPresentation);
    for (const accountId of Object.values(session.accountIds) as Array<string | undefined>) {
      if (!accountId) continue;
      const previous = activeBattles.get(accountId);
      if (active && previous !== session.battleId) {
        activeBattles.set(accountId, session.battleId);
        options.onActiveBattleChange?.(accountId);
      } else if (!active && previous === session.battleId) {
        activeBattles.delete(accountId);
        options.onActiveBattleChange?.(accountId);
      }
    }
  }

  function activeBattleId(accountId: string): string | undefined {
    return activeBattles.get(accountId);
  }

  function spectate(spectatorId: string, targetAccountId: string): View {
    if (activeBattles.has(spectatorId)) throw new PlayerError("战斗中不能观战。");
    const battleId = activeBattles.get(targetAccountId);
    const session = battleId ? sessions.get(battleId) : undefined;
    if (!session) throw new PlayerError("对方没有在战斗中。");
    const side: SideId = session.accountIds.ours === targetAccountId ? "ours" : "enemy";
    spectators.set(spectatorId, { battleId: session.battleId, side });
    return ruleset.spectatorView(session, now(), side);
  }

  function spectating(spectatorId: string): { battleId: string; finished: boolean } | undefined {
    const entry = spectators.get(spectatorId);
    const session = entry ? sessions.get(entry.battleId) : undefined;
    if (!entry || !session) {
      spectators.delete(spectatorId);
      return undefined;
    }
    return { battleId: entry.battleId, finished: Boolean(session.outcome && !session.awaitingPresentation) };
  }

  function spectatorSnapshot(spectatorId: string): View | undefined {
    const entry = spectating(spectatorId) && spectators.get(spectatorId);
    const session = entry ? sessions.get(entry.battleId) : undefined;
    if (!entry || !session) return undefined;
    advanceDue(session, now());
    return ruleset.spectatorView(session, now(), entry.side);
  }

  function subscribeSpectator(spectatorId: string, listener: (snapshot: View) => void): () => void {
    const entry = spectators.get(spectatorId);
    if (!entry || !sessions.has(entry.battleId)) throw new PlayerError("当前没有在观战。");
    const subscription = { side: entry.side, spectator: true as const, notify: listener };
    const battleListeners = listeners.get(entry.battleId) ?? new Set();
    battleListeners.add(subscription);
    listeners.set(entry.battleId, battleListeners);
    return () => battleListeners.delete(subscription);
  }

  function leaveSpectate(spectatorId: string): void {
    spectators.delete(spectatorId);
  }

  function battleAudience(accountId: string): { battleId: string; side?: SideId; accountIds: string[] } | undefined {
    const participating = activeBattles.get(accountId);
    const battleId = participating ?? spectating(accountId)?.battleId;
    const session = battleId ? sessions.get(battleId) : undefined;
    if (!session) return undefined;
    const side: SideId | undefined = participating === undefined ? undefined : session.accountIds.ours === accountId ? "ours" : "enemy";
    const accountIds = new Set((Object.values(session.accountIds) as Array<string | undefined>).filter((id): id is string => Boolean(id)));
    for (const [spectatorId, entry] of spectators) {
      if (entry.battleId === session.battleId) accountIds.add(spectatorId);
    }
    return { battleId: session.battleId, ...(side === undefined ? {} : { side }), accountIds: [...accountIds] };
  }

  function armTimer(session: Session): void {
    const previous = timers.get(session.battleId);
    previous?.();
    timers.delete(session.battleId);
    const expiryDeadline = session.finishedAtMs === null
      ? 0
      : session.finishedAtMs + BATTLE_HISTORY_RETENTION_MS;
    const deadline = session.awaitingPresentation
      ? session.presentationDeadlineMs
      : session.outcome ? expiryDeadline : session.planningDeadlineMs;
    if (!deadline) return;
    const timer = serverSchedule(() => {
      if (sessions.get(session.battleId) !== session || timers.get(session.battleId) !== timer) return;
      timers.delete(session.battleId);
      if (session.outcome && !session.awaitingPresentation) {
        if (session.finishedAtMs !== null && now() >= session.finishedAtMs + BATTLE_HISTORY_RETENTION_MS) {
          listeners.delete(session.battleId);
          sessions.delete(session.battleId);
          return;
        }
        armTimer(session);
        return;
      }
      advanceDue(session, now());
    }, Math.max(0, deadline - now()));
    timers.set(session.battleId, timer);
  }

  function advanceDue(session: Session, currentTime: number): void {
    while (!session.outcome || session.awaitingPresentation) {
      if (session.awaitingPresentation && currentTime >= session.presentationDeadlineMs) {
        finishPresentation(session, session.presentationDeadlineMs);
      } else if (!session.awaitingPresentation && !session.outcome
        && session.planningDeadlineMs > 0
        && !isWaitingForPvpOpponent(session)
        && currentTime >= session.planningDeadlineMs) {
        const playerOrders = session.playerFinished
          ? session.playerOrders
          : ruleset.timeoutOrders(session, session.playerSide);
        if (session.mode === "pvp" && !session.opponentFinished) {
          session.opponentOrders = ruleset.timeoutOrders(session, session.opponentSide);
        }
        resolveSession(
          session,
          playerOrders,
          session.planningDeadlineMs,
        );
      } else {
        break;
      }
      publish(session, currentTime);
    }
    armTimer(session);
  }

  function finishPresentation(session: Session, atMs: number): void {
    session.awaitingPresentation = false;
    session.presentationDeadlineMs = 0;
    if (!session.outcome) {
      session.planningDeadlineMs = atMs + session.planningDurationSeconds * 1000;
    }
  }

  function resolveSession(session: Session, playerOrders: Order[], currentTime: number): void {
    const locked = ruleset.lockRound(session, playerOrders);
    const { playerOrders: lockedPlayerOrders, opponentOrders: lockedOpponentOrders } = locked;
    markCommandResolved(
      session,
      session.playerSide,
      session.playerFinished ? "player" : "timeout",
      lockedPlayerOrders,
      currentTime,
    );
    markCommandResolved(
      session,
      session.opponentSide,
      session.mode === "pve" ? "server" : session.opponentFinished ? "player" : "timeout",
      lockedOpponentOrders,
      currentTime,
    );
    const result = ruleset.resolveRound(session, locked, currentTime);
    options.onResolvedEvents?.(result.events);
    recordReplayRound(session, session.state, result.nextState, result.events,
      { [session.playerSide]: lockedPlayerOrders, [session.opponentSide]: lockedOpponentOrders } as Record<SideId, Order[]>,
      () => ruleset.replay.initialMeta(session), ruleset.replay.digest, ruleset.replay.substitutions?.(result.events) ?? []);
    session.state = result.nextState;
    setReplayInRound(session, true);
    recordEvents(session, result.events);
    setReplayInRound(session, false);
    session.outcome = result.outcome;
    const aiOnly = isAiOnly(session);
    session.awaitingPresentation = !aiOnly;
    session.presentedSides.clear();
    session.presentationDeadlineMs = aiOnly ? 0 : currentTime + ruleset.presentationDurationMs(result.events);

    ruleset.settle(session, currentTime);
    session.finishedAtMs = session.outcome ? currentTime : null;
    if (session.outcome) completeReplay(session);
    ruleset.afterRound(session);

    if (session.outcome) {
      session.playerFinished = true;
      session.opponentFinished = true;
      session.playerOrders = lockedPlayerOrders;
      return;
    }

    session.playerOrders = [];
    session.opponentOrders = session.mode === "pve"
      ? ruleset.planServerOrders(session)
      : [];
    session.playerFinished = false;
    session.opponentFinished = session.mode === "pve";
    if (session.mode === "pve") {
      recordPendingServerCommand(session, session.opponentSide, session.opponentOrders, currentTime);
    }
    session.planningDeadlineMs = aiOnly
      ? currentTime + session.planningDurationSeconds * 1000
      : 0;
  }

  function viewerSide(session: Session, accessToken?: string): SideId {
    if (session.mode === "pve") return session.playerSide;
    if (accessToken === session.accessTokens?.ours) return "ours";
    if (accessToken === session.accessTokens?.enemy) return "enemy";
    throw new Error("战斗访问令牌无效。");
  }

  /** Records new events and drops events older than the most recently resolved round. */
  function recordEvents(session: Session, events: readonly Event[]): void {
    tapReplayEvents(session, events);
    ruleset.onEventsRecorded(session, events);
    const oldestRound = session.state.round - 1;
    session.events = [...session.events.filter((event: Event) => event.round >= oldestRound), ...events];
  }

  return {
    // Public battle store operations.
    createSession, get, finishPlanning, completePresentation, subscribe, current, activeBattleId, spectate, spectating, spectatorSnapshot,
    subscribeSpectator, leaveSpectate, battleAudience, flushHistory, shiftClock, markReplaySave, tagReplay, takeLocalReplay, flushReplays,
    // Operations for the ruleset adapter's own entry points.
    sessions, viewerSide, advanceDue, armTimer, publish, queueHistoryWrite, reportActiveBattle, recordEvents, completeReplay,
  };
}
