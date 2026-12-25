import { getAbility } from "./abilities";
import { flattenEffects } from "./ai-core";
import { createBattleRandom } from "./battle-random";
import { assignEntrySpeedRolls } from "./character-skills";
import { assignEntryInvisibilityRolls } from "./scenario";
import { resolveRound } from "./resolve-round";
import { infuseLingyueInBattle, lingyueInfusionIsFree } from "./star-talent-lingyue";
import { medicineHpGain, rankTacticalOrders, type TacticalAiOptions, type TacticalOrderDecision } from "./tactical-ai";
import { isOrderAccepted, recordSummonUse } from "./order-validation";
import { getInventoryItem, itemAmount, type CombatItemEffect } from "./inventory";
import { reviveHpAtSkillLevel, unitSkillLevel } from "./skill-level";
import type { AbilityEffect, BattleState, RoundOrder, RoundOrders, SideId, UnitId, UnitState } from "./types";
import { determinePvpOutcome, updatePvpScores, type PvpScores } from "./pvp-scoring";
import { PlayerError } from "../player-error";

/**
 * Whole-team move selection and single-round resolution shared by offline training and
 * evaluation: the original tactical player's team orders (only one unit uses medicine on or
 * revives a given target per round), calling in reserve summons, lingyue infusion, and resolving
 * one round by the same rules as the server.
 */

/** Snapshot of the summons each hero can call in now, with ids already set to that position's summon slot; the caller filters legality by the off-field carry rules. */
export type SummonReserves = Partial<Record<UnitId, Array<Extract<UnitState, { kind: "summon" }>>>>;

function rankedOrders(state: BattleState, side: SideId, extra: TacticalAiOptions = {}): RoundOrder[][] {
  return rankedDecisions(state, side, extra).map(decisions => decisions.map(({ order }) => order));
}

/** Candidates per unit (with reasons) after the team ranking and target claims for medicine and revival; the first entry is this round's order. The hero behavior tree also goes through here. */
export function rankedDecisions(state: BattleState, side: SideId, extra: TacticalAiOptions = {}): TacticalOrderDecision[][] {
  const ranked = rankTacticalOrders(state, side, extra);
  // When ranking alone, units all pick the same downed or controlled teammate, and the whole team spends the round on medicine. Only one unit may use medicine on or revive a given target per round:
  // units whose first choice is revival claim first, from fastest to slowest; the rest claim by first-choice priority. Later units skip claimed targets and use their next candidate.
  const claimed = new Map<string, { actorId: UnitId; order: RoundOrder }>();
  const result: TacticalOrderDecision[][] = [];
  const byPriority = ranked.map((decisions, index) => ({ decisions, index }))
    .sort((a, b) => reviveSpeed(state, b.decisions[0]?.order) - reviveSpeed(state, a.decisions[0]?.order)
      || (b.decisions[0]?.priority ?? 0) - (a.decisions[0]?.priority ?? 0) || a.index - b.index);
  for (const { decisions, index } of byPriority) {
    const open = decisions.filter(({ order }) => !claimsTarget(order) || !claimed.has(order.targetIds?.[0] ?? ""));
    const chosen = open.length > 0 ? open : decisions;
    const first = chosen[0]?.order;
    if (first && claimsTarget(first)) claimed.set(first.targetIds?.[0] ?? "", { actorId: first.actorId, order: first });
    result[index] = chosen;
  }
  if (state.mode === "pvp" && extra.allowItems !== false) planReviveFollowUps(state, result, claimed);
  return result;
}

function claimsTarget(order: RoundOrder): boolean {
  return order.abilityId === "useItem" || reviveOf(order) !== undefined;
}

/** The revive effect of a revive order; medicine revival reads the medicine from the item bar. */
function reviveOf(order: RoundOrder, state?: BattleState): Extract<AbilityEffect, { kind: "revive" }> | { item: true } | undefined {
  if (order.abilityId === "useItem") {
    if (!state || order.itemSlot === undefined) return undefined;
    const slot = state.units[order.actorId]?.combatItemSlots?.[order.itemSlot];
    const effect = slot ? getInventoryItem(slot.itemId).combatEffect : undefined;
    return effect?.kind === "medicine" && effect.revive ? { item: true } : undefined;
  }
  return flattenEffects(getAbility(order.abilityId).effect)
    .find((effect): effect is Extract<AbilityEffect, { kind: "revive" }> => effect.kind === "revive");
}

/** Action speed (including skill speed rate) when the first choice is revival, used to decide who revives first; other orders return -1 and are not ranked. */
function reviveSpeed(state: BattleState, order: RoundOrder | undefined): number {
  if (!order || reviveOf(order, state) === undefined) return -1;
  return actionSpeed(state, order);
}

function actionSpeed(state: BattleState, order: RoundOrder): number {
  const speed = state.units[order.actorId]?.baseStats.speed ?? 0;
  return speed * (getAbility(order.abilityId).actionSpeedMultiplierBps ?? 10_000) / 10_000;
}

/**
 * In player battles, max HP after revival equals the injury the revival restores. After a
 * revival, a teammate who acts slower than the reviver follows up with the medicine that best
 * restores HP given the post-revival HP and injury: guihunlu revives with a high cap and little
 * HP, so jishengwan heals more; jiuzhuan huanhundan revives with a cap equal to HP, so juyuandan
 * heals more. It picks the teammate whose first-choice order has the lowest priority to keep
 * damage output, and skips the follow-up when it is expected to restore under three hundred HP.
 */
function planReviveFollowUps(
  state: BattleState,
  result: TacticalOrderDecision[][],
  claimed: Map<string, { actorId: UnitId; order: RoundOrder }>,
): void {
  const busy = new Set([...claimed.values()].map(({ actorId }) => actorId));
  for (const [targetId, { order }] of claimed) {
    const target = state.units[targetId];
    if (target?.condition !== "downed" || reviveOf(order, state) === undefined) continue;
    const revived = revivedState(state, order, target);
    const reviverSpeed = actionSpeed(state, order);
    let best: { index: number; decision: TacticalOrderDecision; priority: number } | undefined;
    result.forEach((decisions, index) => {
      const actor = state.units[decisions[0]?.order.actorId ?? ""];
      if (!actor || actor.condition !== "active" || decisions[0]?.summonCall || busy.has(actor.id) || !actor.combatItemSlots) return;
      if (actionSpeed(state, { actorId: actor.id, abilityId: "useItem" }) >= reviverSpeed) return;
      let pick: { itemSlot: number; gain: number } | undefined;
      actor.combatItemSlots.forEach((slot, itemSlot) => {
        if (!slot || !isOrderAccepted(state, actor.side, { actorId: actor.id, abilityId: "useItem", targetIds: [targetId], itemSlot })) return;
        const effect = getInventoryItem(slot.itemId).combatEffect;
        if (effect?.kind !== "medicine" || effect.revive || effect.hp === undefined) return;
        const gain = medicineHpGain(revived, effect, slot.quality);
        if (gain >= 300 && (!pick || gain > pick.gain)) pick = { itemSlot, gain };
      });
      const priority = decisions[0]?.priority ?? 0;
      if (pick && (!best || priority < best.priority)) {
        best = { index, priority, decision: { order: { actorId: actor.id, abilityId: "useItem", targetIds: [targetId], itemSlot: pick.itemSlot },
          priority, reason: "队友拉起后接着用药补血" } };
      }
    });
    if (!best) continue;
    busy.add(best.decision.order.actorId);
    result[best.index] = [best.decision, ...result[best.index]!];
  }
}

/** Estimates HP and injury after revival: the cap is the restored injury, at least enough to hold the revived HP; healing bonuses are ignored. */
function revivedState(state: BattleState, order: RoundOrder, target: UnitState): Pick<UnitState, "hp" | "injury" | "baseStats" | "level"> {
  const maxHp = target.baseStats.maxHp;
  let hp = 0;
  let injury = 0;
  if (order.abilityId === "useItem") {
    const slot = state.units[order.actorId]!.combatItemSlots![order.itemSlot!]!;
    const effect = getInventoryItem(slot.itemId).combatEffect as Extract<CombatItemEffect, { kind: "medicine" }>;
    hp = effect.hp === undefined ? 0 : itemAmount(effect.hp, slot.quality, target.level);
    injury = effect.injury === undefined ? 0 : itemAmount(effect.injury, slot.quality, target.level);
  } else {
    const effect = reviveOf(order) as Extract<AbilityEffect, { kind: "revive" }>;
    // Level-factor revivals use the reviver's real sect skill level for this move.
    const baseHp = effect.hpLevelFactor !== undefined
      ? reviveHpAtSkillLevel(effect.hpLevelFactor, unitSkillLevel(state.units[order.actorId]!, order.abilityId))
      : effect.hpAmount ?? 0;
    const percentBps = effect.hpPercentBps
      ?? (effect.hpAmount === undefined && effect.hpLevelFactor === undefined ? 5_000 : 0);
    hp = Math.min(baseHp + Math.floor(maxHp * percentBps / 10_000),
      effect.maximumPerTargetLevel === undefined ? Infinity : (target.level ?? 0) * effect.maximumPerTargetLevel);
    injury = Math.min((effect.injuryAmount ?? 0) + Math.floor(hp * (effect.injuryHpBps ?? 0) / 10_000)
      + Math.floor(maxHp * (effect.injuryMaxHpBps ?? 0) / 10_000),
      effect.maximumInjuryPerTargetLevel === undefined ? Infinity : (target.level ?? 0) * effect.maximumInjuryPerTargetLevel);
  }
  hp = Math.max(1, Math.min(hp, maxHp));
  const cap = Math.min(maxHp, Math.max(hp, injury));
  return { hp, injury: maxHp - cap, baseStats: target.baseStats, level: target.level };
}

/**
 * Orders from the scoring layer alone, without the behavior tree: the fixed baseline for offline evaluation and training.
 * To play a team, use `planPlayerDecisions`. `extra` passes situation info such as consecutive battles and reserve summons; see `TacticalAiOptions`.
 */
export function tacticalOrders(state: BattleState, side: SideId, extra: TacticalAiOptions = {}): RoundOrders {
  return rankedOrders(state, side, extra).map(orders => orders[0]);
}

/** Takes the summons to call in from the reserve snapshot by summon order and hands them to the resolver to replace the slot. */
export function calledSummonsFor(orders: RoundOrders, reserves: SummonReserves = {}): Record<UnitId, UnitState> {
  const result: Record<UnitId, UnitState> = {};
  for (const order of orders) {
    if (order.abilityId !== "callSummon") continue;
    const reserve = reserves[order.actorId]?.find(unit => unit.collectionSummonId === order.summonId);
    if (!reserve) throw new PlayerError(`${order.actorId} 没有可召入的召唤兽 ${order.summonId}`);
    result[order.actorId] = structuredClone(reserve);
  }
  return result;
}

/** Player battles have no round limit and are decided by score only when both sides are wiped out in the same round or every unit defends for five consecutive rounds; non-player battles use the resolver's outcome directly, with `scores` set to `undefined`. */
export function resolvePvpRound(state: BattleState, scores: PvpScores | undefined, orders: RoundOrders, seed: string,
  calledSummons: Record<UnitId, UnitState>, summonUses: Readonly<Record<UnitId, number>>) {
  const ordered = [...orders].sort((a, b) => Number(state.units[a.actorId].side === "enemy")
    - Number(state.units[b.actorId].side === "enemy") || a.actorId.localeCompare(b.actorId));
  const random = createBattleRandom(seed);
  const result = resolveRound(state, ordered, { random, calledSummons, summonUses });
  // Newly called units enter under the same rules as in the battle store.
  assignEntryInvisibilityRolls(result.nextState, random);
  assignEntrySpeedRolls(result.nextState, random);
  const nextUses = { ...summonUses };
  for (const event of result.events) {
    if (event.type === "SummonCreated") recordSummonUse(event, calledSummons, nextUses);
  }
  const next = { events: result.events, state: result.nextState, summonUses: nextUses };
  if (!scores) return { ...next, scores, outcome: result.outcome };
  const nextScores = structuredClone(scores);
  updatePvpScores(nextScores, result.nextState, result.events, nextUses);
  const outcome = determinePvpOutcome(nextScores, state.round, result.outcome, seed);
  return { ...next, scores: nextScores, outcome };
}

/** `infuse` lists lingyue heroes whose infusion runs first in the planning phase; infusion does not use the order and rewrites the situation before this round resolves. */
interface TeamCandidate { label: string; orders: RoundOrders; infuse: UnitId[] }


function canInfuse(state: BattleState, unit: UnitState): boolean {
  return unit.kind === "hero" && unit.sectId === "lingyue" && unit.condition === "active"
    && infuseLingyueInBattle(structuredClone(state), unit.id, "infuse-check").success;
}

/**
 * Lingyue heroes on this side that can infuse now. Qinghui infusion has no cost and runs as the
 * default with every candidate; liuguang infusion consumes one spirit mark, so after the best
 * move is chosen the sim compares infusing against not infusing.
 */
export function lingyueInfusers(state: BattleState, side: SideId): { free: UnitId[]; optional: UnitId[] } {
  const able = Object.values(state.units).filter(unit => unit.side === side && canInfuse(state, unit));
  return { free: able.filter(lingyueInfusionIsFree).map(unit => unit.id),
    optional: able.filter(unit => !lingyueInfusionIsFree(unit)).map(unit => unit.id) };
}

/** Rewrites a copy of the situation with the candidate's infusion list first; returns it unchanged when there is no infusion. */
export function withInfusions(state: BattleState, infuse: readonly UnitId[], seed: string): BattleState {
  if (infuse.length === 0) return state;
  const next = structuredClone(state);
  for (const actorId of infuse) infuseLingyueInBattle(next, actorId, seed);
  return next;
}
