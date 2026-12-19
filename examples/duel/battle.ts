import { createBattleRandom } from "../../battle/battle-random";
import { createEventCollector } from "../../battle/event-collector";
import { BASIS_POINTS, type RandomSource } from "../../battle/rolls";
import { replayHash, verifyReplay } from "../../battle/verify-replay";
import type { BattleMode, SideId } from "../../battle/side";
import { PlayerError } from "../../player-error";
import { serverNow, serverUuid } from "../../runtime";
import { saveBattleHistory } from "../../server/battle-history-repository";
import {
  createBattleKernel, isWaitingForPvpOpponent, type BattlePhase, type BattleRuleset, type KernelSession, type LockedRound,
} from "../../server/battle-kernel";
import type { Database } from "../../server/database";
import type { createReplayFeed } from "../../server/replay-feed";
import { finishReplay, recordedRounds, type FinishedReplay, type ReplayFile } from "../../server/replay-recorder";
import { saveReplay, type ReplayLabelColumn } from "../../server/replay-repository";

/** How long each side has to submit orders. */
export const PLANNING_SECONDS = 30;
/** A battle still undecided after this many rounds is a draw. */
const MAX_ROUNDS = 30;
/** The sample's replay label: the PvE encounter name (empty for PvP). */
export const REPLAY_LABEL: ReplayLabelColumn = { key: "encounter", column: "encounter" };

export interface Unit {
  id: string; side: SideId; name: string; maxHp: number; hp: number; attack: number; defence: number; speed: number;
}
export interface DuelState { round: number; units: Record<string, Unit> }
export type DuelOrder = { actorId: string; action: "attack"; targetId: string } | { actorId: string; action: "defend" };
type EventBody =
  | { type: "Defended"; actorId: string }
  | { type: "Attacked"; actorId: string; targetId: string; damage: number; targetHp: number }
  | { type: "Defeated"; unitId: string }
  | { type: "BattleEnded"; winner: SideId | "draw"; reason: string };
export type DuelEvent = EventBody & { eventId: string; round: number };
export interface DuelOutcome { winner: SideId | "draw"; reason: string }

export interface DuelSession extends KernelSession<DuelState, DuelOrder, DuelEvent, DuelOutcome> {
  seed: string;
  names: Partial<Record<SideId, string>>;
}

export interface DuelView {
  battleId: string;
  mode: BattleMode;
  side: SideId;
  spectator: boolean;
  phase: BattlePhase;
  round: number;
  units: Unit[];
  /** Events of the most recently resolved round. */
  events: DuelEvent[];
  outcome: DuelOutcome | null;
  planningDeadlineMs: number;
  presentationDeadlineMs: number;
  waitingForOpponent: boolean;
  ordersSubmitted: boolean;
  opponentSubmitted: boolean;
  ignoredOrderActorIds?: string[];
}

export type DuelReplay = ReplayFile<Unit, DuelEvent, DuelOrder, { hp: number }, DuelOutcome, BattleMode>;
export type DuelFinished = FinishedReplay<DuelReplay>;

function digest(state: DuelState) {
  return Object.fromEntries(Object.values(state.units).map((unit) => [unit.id, { hp: unit.hp }]));
}

/** Re-run the saved orders with the current rules and compare both events and end-of-round health. */
export function verifyDuelReplay(replay: DuelReplay) {
  let state: DuelState = { round: 1, units: replay.initial.units };
  let events: DuelEvent[] = [];
  const rounds = replay.rounds.map(({ round, orders, events, end }) => ({ round, orders, hash: replayHash(events, end) }));
  return verifyReplay({ rounds }, {
    apply({ orders }) {
      const result = resolveDuelRound(state, [...orders.ours, ...orders.enemy], createBattleRandom(replay.battle.seed));
      state = result.nextState;
      events = result.events;
    },
    stateHash: () => replayHash(events, digest(state)),
  });
}

const UNIT_TYPES = {
  knight: { name: "Knight", maxHp: 30, attack: 7, defence: 4, speed: 3 },
  archer: { name: "Archer", maxHp: 22, attack: 8, defence: 2, speed: 5 },
  brigand: { name: "Brigand", maxHp: 18, attack: 6, defence: 2, speed: 4 },
  chief: { name: "Brigand Chief", maxHp: 24, attack: 7, defence: 3, speed: 2 },
};

function unit(side: SideId, type: keyof typeof UNIT_TYPES): Unit {
  const stats = UNIT_TYPES[type];
  return { id: `${side}-${type}`, side, ...stats, hp: stats.maxHp };
}

const opposite = (side: SideId): SideId => (side === "ours" ? "enemy" : "ours");
const alive = (state: DuelState, side: SideId) =>
  Object.values(state.units).filter((entry) => entry.side === side && entry.hp > 0).sort((a, b) => a.id.localeCompare(b.id));

/** Auto-orders, used for the server-planned side, for timeouts and for units a player left without orders. */
function autoOrder(state: DuelState, actor: Unit): DuelOrder {
  const target = alive(state, opposite(actor.side)).sort((a, b) => a.hp - b.hp)[0];
  return target ? { actorId: actor.id, action: "attack", targetId: target.id } : { actorId: actor.id, action: "defend" };
}
const autoOrders = (state: DuelState, side: SideId) => alive(state, side).map((actor) => autoOrder(state, actor));

function parseOrders(state: DuelState, side: SideId, input: unknown): DuelOrder[] {
  if (!Array.isArray(input)) throw new PlayerError("Orders must be a list.");
  const own = new Set(alive(state, side).map((entry) => entry.id));
  const targets = new Set(alive(state, opposite(side)).map((entry) => entry.id));
  const seen = new Set<string>();
  return input.map((raw: { actorId?: unknown; action?: unknown; targetId?: unknown }) => {
    const actorId = String(raw?.actorId);
    if (!own.has(actorId) || seen.has(actorId)) throw new PlayerError(`Unit ${actorId} cannot take an order.`);
    seen.add(actorId);
    if (raw.action === "defend") return { actorId, action: "defend" };
    if (raw.action === "attack" && targets.has(String(raw.targetId))) return { actorId, action: "attack", targetId: String(raw.targetId) };
    throw new PlayerError("An order is either defend or attack with a living enemy target.");
  });
}

function outcomeOf(state: DuelState, resolvedRound: number): DuelOutcome | null {
  const oursDown = alive(state, "ours").length === 0;
  const enemyDown = alive(state, "enemy").length === 0;
  if (oursDown && enemyDown) return { winner: "draw", reason: "all-down" };
  if (oursDown || enemyDown) return { winner: oursDown ? "enemy" : "ours", reason: "defeated" };
  return resolvedRound >= MAX_ROUNDS ? { winner: "draw", reason: "round-limit" } : null;
}

/**
 * One round: defenders take half damage this round; attackers act fastest first (speed, then a seeded roll), a target
 * that already fell is replaced by the weakest living enemy, and damage is attack minus defence with a seeded -2..+2.
 */
export function resolveDuelRound(state: DuelState, orders: readonly DuelOrder[], random: RandomSource) {
  const next = structuredClone(state);
  const round = state.round;
  const collector = createEventCollector<EventBody, DuelEvent>(round, "");
  const defending = new Set(orders.filter((order) => order.action === "defend").map((order) => order.actorId));
  for (const actorId of defending) if (next.units[actorId]?.hp) collector.emit({ type: "Defended", actorId });
  const attacks = orders.flatMap((order) => (order.action === "attack" && next.units[order.actorId]?.hp ? [order] : []))
    .map((order) => {
      const actor = next.units[order.actorId];
      const roll = random({ round, sourceId: actor.id, targetId: actor.id, checkId: "initiative" });
      return { order, actor, initiative: actor.speed * BASIS_POINTS + roll };
    })
    .sort((a, b) => b.initiative - a.initiative || a.actor.id.localeCompare(b.actor.id));
  for (const { order, actor } of attacks) {
    if (actor.hp === 0) continue;
    const chosen = next.units[order.targetId];
    const target = chosen && chosen.hp > 0 ? chosen : alive(next, opposite(actor.side)).sort((a, b) => a.hp - b.hp)[0];
    if (!target) break;
    const roll = random({ round, actionId: actor.id, sourceId: actor.id, targetId: target.id, checkId: "damage" });
    const base = Math.max(1, actor.attack - target.defence + Math.floor((roll * 5) / BASIS_POINTS) - 2);
    const damage = defending.has(target.id) ? Math.ceil(base / 2) : base;
    target.hp = Math.max(0, target.hp - damage);
    collector.emit({ type: "Attacked", actorId: actor.id, targetId: target.id, damage, targetHp: target.hp });
    if (target.hp === 0) collector.emit({ type: "Defeated", unitId: target.id });
  }
  next.round = round + 1;
  const outcome = outcomeOf(next, round);
  if (outcome) collector.emit({ type: "BattleEnded", ...outcome });
  return { nextState: next, events: collector.events, outcome };
}

function viewOf(session: DuelSession, side: SideId, spectator: boolean): DuelView {
  const phase: BattlePhase = session.awaitingPresentation ? "presenting" : session.outcome ? "finished" : "planning";
  const finished = (forSide: SideId) => phase === "planning" && (forSide === session.playerSide ? session.playerFinished : session.opponentFinished);
  return {
    battleId: session.battleId, mode: session.mode, side, spectator, phase, round: session.state.round,
    units: Object.values(session.state.units).map((entry) => ({ ...entry })),
    events: session.events.filter((event) => event.round === session.state.round - 1),
    outcome: session.outcome, planningDeadlineMs: phase === "planning" ? session.planningDeadlineMs : 0,
    presentationDeadlineMs: session.presentationDeadlineMs, waitingForOpponent: isWaitingForPvpOpponent(session),
    ordersSubmitted: !spectator && finished(side), opponentSubmitted: finished(opposite(side)),
  };
}

export interface DuelBattleOptions {
  database: Database;
  feed?: ReturnType<typeof createReplayFeed>;
  isAi(accountId: string): boolean;
  playerName(accountId: string): string;
  /** Called once when a battle is decided. */
  finished(session: DuelSession): void;
}

/** The sample's battle store: the engine kernel plus the duel ruleset, and the two ways to start a battle. */
export function createDuelBattles(options: DuelBattleOptions) {
  function broadcast(session: DuelSession) {
    if (!options.feed || session.mode !== "pvp") return;
    const { initial, rounds } = recordedRounds(session);
    const side = (id: SideId) => ({
      name: session.names[id] ?? id, controller: session.aiSides[id] ? "agent" : "player",
      lineup: Object.values(session.state.units).filter(unit => unit.side === id).map(unit => unit.name),
    });
    options.feed.publish({
      replayId: session.battleId, format: "duel-replay", startedAtMs: session.startedAtMs,
      sides: { ours: side("ours"), enemy: side("enemy") }, initial: initial ?? { units: session.state.units }, rounds,
      finish: session.outcome ? { atMs: session.finishedAtMs!, result: session.outcome } : undefined,
    });
  }

  const ruleset: BattleRuleset<DuelSession, DuelView, LockedRound<DuelOrder>, DuelFinished> = {
    view: (session, _now, side) => viewOf(session, side, false),
    spectatorView: (session, _now, side) => viewOf(session, side, true),
    acceptOrders(session, side, input) {
      const submitted = parseOrders(session.state, side, input);
      const effective = alive(session.state, side)
        .map((actor) => submitted.find((order) => order.actorId === actor.id) ?? autoOrder(session.state, actor));
      return { submitted, effective, ignoredActorIds: [] };
    },
    timeoutOrders: (session, side) => autoOrders(session.state, side),
    lockRound: (session, playerOrders) => ({ playerOrders, opponentOrders: session.opponentOrders }),
    resolveRound: (session, locked) =>
      resolveDuelRound(session.state, [...locked.playerOrders, ...locked.opponentOrders], createBattleRandom(session.seed)),
    onEventsRecorded: () => {},
    settle(session) { if (session.outcome) options.finished(session); },
    afterRound: broadcast,
    planServerOrders: (session) => autoOrders(session.state, session.opponentSide),
    presentationDurationMs: (events) => 1000 + 300 * events.length,
    replay: {
      digest,
      initialMeta: () => ({}),
      finish: (session) => finishReplay<DuelReplay, DuelOutcome, BattleMode, unknown>(session, {
        battleId: session.battleId, mode: session.mode, seed: session.seed, playerSide: session.playerSide,
        accountIds: session.accountIds, startedAtMs: session.startedAtMs, finishedAtMs: session.finishedAtMs ?? serverNow(),
        outcome: session.outcome,
      }, serverUuid(), { format: "duel-replay", serverBuild: () => null }, ({ units }) => ({
        category: session.mode,
        battleMeta: session.mode === "pve" ? { [REPLAY_LABEL.key]: session.names.enemy } : {},
        won: session.outcome?.winner === session.playerSide,
        sides: Object.fromEntries((["ours", "enemy"] as const).map((side) => [side, {
          ...(session.accountIds[side] ? { accountId: session.accountIds[side] } : {}),
          name: session.names[side] ?? side,
          controller: session.accountIds[side] ? "player" : "server",
          lineup: Object.values(units).filter((entry) => entry.side === side).map((entry) => entry.name),
        }])) as DuelReplay["battle"]["sides"],
        decision: { upload: true, local: false, reason: "every-battle" },
      })),
      allowsLateLocalSave: () => false,
    },
  };

  const kernel = createBattleKernel(ruleset, {
    persistHistory: (record) => saveBattleHistory(options.database, record),
    persistReplay: (finished) => saveReplay(options.database, finished, REPLAY_LABEL),
  }, serverNow);

  /** Starts a PvE battle against two brigands, or opens a PvP battle that waits for a second account to join. */
  function start(accountId: string, mode: BattleMode): DuelView {
    if (kernel.activeBattleId(accountId)) throw new PlayerError("You are already in a battle.");
    const createdAtMs = serverNow();
    const units = mode === "pve"
      ? [unit("ours", "knight"), unit("ours", "archer"), unit("enemy", "brigand"), unit("enemy", "chief")]
      : [unit("ours", "knight"), unit("ours", "archer"), unit("enemy", "knight"), unit("enemy", "archer")];
    const state: DuelState = { round: 1, units: Object.fromEntries(units.map((entry) => [entry.id, entry])) };
    const session = kernel.createSession({
      seed: serverUuid(), mode, startedAtMs: createdAtMs, state, playerSide: "ours",
      planningDurationSeconds: PLANNING_SECONDS, accountId, ai: options.isAi(accountId),
      names: { ours: options.playerName(accountId), ...(mode === "pve" ? { enemy: "Brigands" } : {}) },
    });
    return viewOf(session, "ours", false);
  }

  /** The second account joins an open PvP battle on the enemy side; planning starts now. */
  function join(battleId: string, accountId: string): DuelView {
    const session = kernel.sessions.get(battleId);
    if (!session || !isWaitingForPvpOpponent(session)) throw new PlayerError("That battle is not waiting for an opponent.");
    if (session.accountIds.ours === accountId) throw new PlayerError("You cannot join your own battle.");
    if (kernel.activeBattleId(accountId)) throw new PlayerError("You are already in a battle.");
    const time = serverNow();
    session.accountIds.enemy = accountId;
    session.aiSides.enemy = options.isAi(accountId);
    session.names.enemy = options.playerName(accountId);
    session.planningDeadlineMs = time + PLANNING_SECONDS * 1000;
    kernel.publish(session, time);
    kernel.armTimer(session);
    broadcast(session);
    return viewOf(session, "enemy", false);
  }

  /** The access token of the account's side; PvE battles need none. */
  function tokenFor(battleId: string, accountId: string): string | undefined {
    const session = kernel.sessions.get(battleId);
    if (!session || !Object.values(session.accountIds).includes(accountId)) throw new PlayerError("You are not in that battle.");
    return session.accessTokens?.[session.accountIds.ours === accountId ? "ours" : "enemy"];
  }

  return { kernel, start, join, tokenFor };
}

export type DuelBattles = ReturnType<typeof createDuelBattles>;
