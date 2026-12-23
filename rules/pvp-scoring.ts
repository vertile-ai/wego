import { getAbility } from "./abilities";
import { SUMMON_LIMIT } from "./order-validation";
import { COMBAT_CONSUMABLE_SLOT_COUNT } from "./inventory";
import { createHash } from "node:crypto";
import type { BattleEvent, BattleOutcome, BattleState, SideId } from "./types";

/** One side's board and remaining resources at round end; once a hero is down, its summon calls and medicine slots no longer count. */
export interface PvpBoard {
  heroes: number;
  /** Sum of HP fractions of standing heroes; five heroes at full HP give 5. */
  heroHp: number;
  /** Living summons and nascent spirits on the field. */
  companions: number;
  companionHp: number;
  summonCalls: number;
  medicineSlots: number;
}

export interface PvpScore {
  board: PvpBoard;
  damage: number;
  healing: number;
  heroDeaths: number;
  summonDeaths: number;
  consumablesUsed: number;
  /** Executed rage abilities, including casts with a waived cost. */
  specialsUsed: number;
  actionsUsed: number;
  formationsUsed: number;
  petsCalled: number;
  nascentDowns: number;
}

/** Consecutive all-defend rounds after which a PVP battle is settled by score. */
export const PVP_ALL_DEFEND_ROUND_LIMIT = 5;

export interface PvpScores extends Record<SideId, PvpScore> {
  /** Consecutive rounds in which every action on both sides was a defend. */
  allDefendRounds: number;
}

/** Scoring weights. */
export const PVP_SCORE_WEIGHTS = {
  hero: 5_000, heroHp: 5_000, companion: 1_000, companionHp: 1_000, summonCall: 150, medicineSlot: 50, combat: 3_000,
} as const;
const HERO_DOWN_VALUE = 2_000;
const COMPANION_DOWN_VALUE = 1_000;

function pvpBoard(state: BattleState, side: SideId, summonUses: Readonly<Record<string, number>>): PvpBoard {
  const board: PvpBoard = { heroes: 0, heroHp: 0, companions: 0, companionHp: 0, summonCalls: 0, medicineSlots: 0 };
  for (const unit of Object.values(state.units)) {
    if (unit.side !== side || unit.condition !== "active") continue;
    const hp = Math.min(1, Math.max(0, unit.hp) / unit.baseStats.maxHp);
    if (unit.kind === "hero") {
      board.heroes++;
      board.heroHp += hp;
      board.summonCalls += Math.max(0, SUMMON_LIMIT - (summonUses[unit.id] ?? 0));
      board.medicineSlots += Math.max(0, COMBAT_CONSUMABLE_SLOT_COUNT - (unit.combatItemActivated?.length ?? 0));
    } else if (unit.kind === "summon" || unit.kind === "nascent-spirit") {
      board.companions++;
      board.companionHp += hp;
    }
  }
  return board;
}

export function createPvpScores(state: BattleState): PvpScores {
  const empty = (side: SideId): PvpScore => ({
    board: pvpBoard(state, side, {}), damage: 0, healing: 0,
    heroDeaths: 0, summonDeaths: 0, consumablesUsed: 0, specialsUsed: 0, actionsUsed: 0, formationsUsed: 0, petsCalled: 0, nascentDowns: 0,
  });
  return { ours: empty("ours"), enemy: empty("enemy"), allDefendRounds: 0 };
}

/** Accumulate this round's authoritative events and replace the end-of-round board. */
export function updatePvpScores(scores: PvpScores, state: BattleState, events: readonly BattleEvent[],
  summonUses: Readonly<Record<string, number>>): void {
  for (const side of ["ours", "enemy"] as const) scores[side].board = pvpBoard(state, side, summonUses);
  const byId = new Map(events.map((event) => [event.eventId, event]));
  const actions = events.filter((event) => event.type === "ActionStarted");
  scores.allDefendRounds = actions.length > 0 && actions.every((event) => event.abilityId === "defend")
    ? scores.allDefendRounds + 1 : 0;
  const calls = new Set(actions.filter(event => event.abilityId === "callSummon").map(event => event.actionId));
  for (const event of events) {
    if (event.type === "ActionStarted") {
      const actor = state.units[event.actorId];
      if (actor && event.rootAction && event.abilityId !== "defend") scores[actor.side].actionsUsed++;
      if (actor && getAbility(event.abilityId).tags.includes("rage")) scores[actor.side].specialsUsed++;
    } else if (event.type === "FormationSkillActivated") {
      scores[event.side].formationsUsed++;
    } else if (event.type === "NascentSpiritDowned") {
      const target = state.units[event.targetId];
      if (target) scores[target.side].nascentDowns++;
    } else if (event.type === "DamageApplied") {
      const source = state.units[event.sourceId];
      const target = state.units[event.targetId];
      if (source && target && source.side !== target.side) {
        // Lethal overkill does not count; instant divine revival does not erase damage.
        scores[source.side].damage += Math.min(Math.max(0, event.amount), Math.max(0, event.hpBefore));
      }
    } else if (event.type === "HealApplied") {
      const source = state.units[event.sourceId];
      const target = state.units[event.targetId];
      if (source && target && source.side === target.side) {
        scores[source.side].healing += Math.max(0, event.hpAfter - event.hpBefore);
      }
    } else if (event.type === "SummonCreated") {
      const target = state.units[event.targetId];
      if (target?.kind === "summon" && calls.has(event.actionId)) scores[target.side].petsCalled++;
    } else if (event.type === "ConsumableUsed") {
      const actor = state.units[event.actorId];
      if (actor) scores[actor.side].consumablesUsed++;
    } else if (["HeroDowned", "SystemDowned", "UnitExited", "SummonGhosted", "SummonExited"].includes(event.type)
      && "causeEventId" in event && "targetId" in event) {
      const target = state.units[event.targetId];
      if (!target || ("corpseRemoved" in event && event.corpseRemoved)) continue;
      const cause = byId.get(event.causeEventId);
      // Banishing an already dead ghost is not a second death.
      if (cause?.type === "DamageApplied" && cause.hpBefore <= 0) continue;
      scores[target.side][target.kind === "summon" ? "summonDeaths" : "heroDeaths"]++;
    }
  }
}

/** Combined casualties of both sides, used to tell whether any unit fell during a stalemate. */
export function pvpDeathCount(scores: PvpScores): number {
  return (["ours", "enemy"] as const).reduce((total, side) =>
    total + scores[side].heroDeaths + scores[side].summonDeaths + scores[side].nascentDowns, 0);
}

/** Combat value: effective damage dealt, plus the converted value of every opposing unit that was downed or killed. */
function combatValue(own: PvpScore, opponent: PvpScore): number {
  return own.damage + opponent.heroDeaths * HERO_DOWN_VALUE
    + (opponent.summonDeaths + opponent.nascentDowns) * COMPANION_DOWN_VALUE;
}

function pvpScoreTotal(own: PvpScore, opponent: PvpScore): number {
  const { board } = own;
  const weights = PVP_SCORE_WEIGHTS;
  const value = combatValue(own, opponent);
  const both = value + combatValue(opponent, own);
  return Math.round(board.heroes * weights.hero + board.heroHp * weights.heroHp
    + board.companions * weights.companion + board.companionHp * weights.companionHp
    + board.summonCalls * weights.summonCall + board.medicineSlots * weights.medicineSlot
    // Combat value only splits a fixed number of points by each side's share, so a long fight never outweighs the board.
    + (both > 0 ? value / both * weights.combat : 0));
}

/** Both sides contribute to one match value. Returning an even winner award keeps the loser's half exact. */
export function pvpMatchPoints(scores: PvpScores, rounds: number): number {
  const both = (key: Exclude<keyof PvpScore, "board">) => scores.ours[key] + scores.enemy[key];
  const combat = both("damage") / 1500 + both("healing") / 3000;
  const activity = Math.max(0, rounds) + both("actionsUsed") / 4 + 3 * both("specialsUsed")
    + 5 * both("formationsUsed") + 2 * both("consumablesUsed") + 3 * both("petsCalled")
    + 4 * (both("heroDeaths") + both("nascentDowns")) + 2 * both("summonDeaths");
  return 2 * Math.floor(1 + combat + Math.sqrt(activity));
}

export function pvpScoreTotals(scores: PvpScores): Record<SideId, number> {
  return { ours: pvpScoreTotal(scores.ours, scores.enemy), enemy: pvpScoreTotal(scores.enemy, scores.ours) };
}

/**
 * PVP has no round limit: one side must be wiped out. Scores decide only a simultaneous mutual wipe,
 * or a stalemate after both sides did nothing but defend for PVP_ALL_DEFEND_ROUND_LIMIT rounds in a row.
 */
export function determinePvpOutcome(
  scores: PvpScores,
  completedRound: number,
  outcome: BattleOutcome | null,
  seed: string,
): BattleOutcome | null {
  const mutualDefeat = outcome?.defeatedSides.length === 2;
  if (mutualDefeat || (!outcome && scores.allDefendRounds >= PVP_ALL_DEFEND_ROUND_LIMIT)) {
    const totals = pvpScoreTotals(scores);
    const tied = totals.ours === totals.enemy;
    const winner: SideId = tied
      ? (createHash("sha256").update(`${seed}|pvp-score|${completedRound}`).digest()[0] < 128 ? "ours" : "enemy")
      : totals.ours > totals.enemy ? "ours" : "enemy";
    return {
      winner, defeatedSides: outcome?.defeatedSides ?? [],
      reason: mutualDefeat ? "mutual-defeat" : "all-defend", scores: totals, scoreTieBreak: tied,
    };
  }
  return outcome ? { ...outcome, scores: pvpScoreTotals(scores) } : null;
}
