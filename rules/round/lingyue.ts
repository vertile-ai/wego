import { starTalentEffectId } from "../star-talents";
import { statusIsDispellable, statusIsNegative } from "../status-classes";
import { isLingyueSecondActionAbility } from "../lingyue-second-order";
import { getAbility } from "../abilities";
import { Battle } from "../battle";
import { applyLingyueActionState, applyLingyueRoundEnd, applyLingyueRoundStart, ensureLingyueBattleState, evaluateStarTalentLingyue, hasLingyueStarSkill, lingyueAbilityKey, lingyueActionStateView, lingyuePathForPage, type LingyueBattleState } from "../star-talent-lingyue";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, ActionSkipReason, RoundOrder, SideId, StatusInstance } from "../types";
import { gainRage } from "./character-skills";
import { type EventCollector, type PendingAction, type RandomSource, friendlyOutputSectCountFor, readRoll } from "./shared";
import { emitStarTalentStatusApplied } from "./star-talent-seal";
import { starTalentRoll } from "./star-talent-physical";
import { applyStatus, emitDefeatTransition, emitStatusRemovals } from "./status";

export function lingyueBattleStateOf(unit: BattleUnit): LingyueBattleState | undefined {
  const state = unit.toState();
  if (lingyuePathForPage(state.starTalentPageId) === undefined) return undefined;
  return unit.starTalentBattle.lingyue;
}

export function ensureLingyueBattleStateOf(unit: BattleUnit): LingyueBattleState | undefined {
  const state = unit.toState();
  if (lingyuePathForPage(state.starTalentPageId) === undefined) return undefined;
  return ensureLingyueBattleState(unit.starTalentBattle);
}

/** The skill effect includes revival: Zidian II applies to revival spells and revival divine skills alike. */
export function revivesTargets(effect: AbilityEffect | undefined): boolean {
  return effect?.kind === "revive" || effect?.kind === "sequence" && effect.effects.some(revivesTargets);
}

/** Brown crystal: when Guwu ends through expiry, Lianjue or revival, gain 30 rage and remove all own debuffs. */
export function applyGuwuEnded(collector: EventCollector, actionId: string, unit: BattleUnit): void {
  if (!hasLingyueStarSkill(unit.toState(), 13017)) return;
  gainRage(collector, unit, unit.id, 30, actionId);
  emitStatusRemovals(collector, actionId, unit.id, unit.id,
    unit.removeStatuses(status => statusIsNegative(status) && statusIsDispellable(status)), "dispel");
}

/** Star burst resolves immediately when switched on with an order: Qinghui enters Guwu for 1 round, Liuguang gains and spends a Lingyin. */
export function applyLingyueStarBurst(battle: Battle, collector: EventCollector, unit: BattleUnit, random: RandomSource): void {
  const lingyue = ensureLingyueBattleStateOf(unit);
  if (lingyue === undefined) return;
  const actionId = `r${battle.round}-star-burst-${unit.id}`;
  const result = applyLingyueActionState(lingyue, unit.toState(), {
    operation: "star-burst",
    abilityId: "star-burst",
    actionId,
    roundNumber: battle.round,
    starBurstActive: true,
    markId: lingyue.automaticMarkId,
    roll: (checkId, chanceBps) => readRoll(random, {
      round: battle.round, actionId, sourceId: unit.id, targetId: unit.id, checkId: `star-talent.${checkId}`,
    }) < chanceBps,
  });
  if (result.gainedRage > 0) gainRage(collector, unit, unit.id, result.gainedRage, actionId);
}

/** WEGO setting: the Yaoling text gives no duration, so it lasts until the next use of a tier-three medicine. */
const MEDICINE_SPIRIT_ROUNDS = 999;

/**
 * Native preconditions for Lingyue base skills. The skill effect itself still goes through the shared applyEffect;
 * this only rejects clearly invalid orders before resources are spent, targets chosen and side effects written:
 * the three Yuezhou skills need Guwu, Qiling/Yinyue cannot be used in Guwu, and Baijie needs one Lingyin.
 * Liuguang Zidian I is an exception that allows Yuezhou Shouyu while holding three Lingyin.
 */
export function lingyueActionSkipReason(actor: BattleUnit, ability: AbilityDefinition, round: number): ActionSkipReason | undefined {
  const state = actor.toState();
  if (lingyuePathForPage(state.starTalentPageId) === undefined) return undefined;
  const key = lingyueAbilityKey(ability.id);
  if (key === undefined) return undefined;
  const lingyue = lingyueBattleStateOf(actor);
  const marks = lingyue?.marks ?? [];
  const guwuActive = (lingyue?.guwuUntilRound ?? 0) >= round;
  if (key === "moonStrike" || key === "moonChain") {
    return guwuActive ? undefined : "unavailable-ability";
  }
  if (key === "moonGuard") {
    const markException = state.starTalentIds?.some(id => starTalentEffectId(id) === 13148) === true && marks.length >= 3;
    return guwuActive || markException ? undefined : "unavailable-ability";
  }
  if (key === "marks" || key === "markInfusion") {
    return guwuActive ? "unavailable-ability" : undefined;
  }
  if (key === "baiJie" && marks.length < 1) return "unavailable-ability";
  return undefined;
}

/**
 * Queues the Yuezhou Lianjue second order after all resources, targets and effects of the first action resolved successfully.
 * The server validates the nested order in advance; this checks again against the actual statuses and the current action result,
 * so calling the resolver directly without the server cannot grant an extra action out of nothing.
 */
export function queueLingyueSecondOrder(
  actor: BattleUnit,
  ability: AbilityDefinition,
  pendingAction: PendingAction,
  pending: PendingAction[],
  index: number,
  collector: EventCollector,
  actionId: string,
): void {
  if (pendingAction.isLingyueSecondOrder === true) {
    if (pendingAction.lingyueMoonChainPersistent === true) return;
    const removed = actor.removeStatuses((status) => (
      status.statusId === "lingyueMoonChain"
        && (pendingAction.lingyueMoonChainSourceId === undefined
          || status.sourceId === pendingAction.lingyueMoonChainSourceId)
        && (pendingAction.lingyueMoonChainSourceSkillId === undefined
          || status.sourceSkillId === pendingAction.lingyueMoonChainSourceSkillId)
    ), 1);
    for (const status of removed) {
      collector.emit({
        type: "StatusRemoved",
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        statusId: status.statusId,
        sourceSkillId: status.sourceSkillId,
      });
    }
    return;
  }
  if (!actor.isActive()) return;
  if (!actor.statuses.some(status => status.statusId === "lingyueMoonChain")) return;
  // The first action may be any order; defend, protect and flee do not trigger a second action. The second action may only be
  // a sect skill, soul formula or normal attack; if not specified it reuses the first action, and nothing is added if the first action does not qualify.
  if (["defend", "protect", "flee"].includes(ability.id)) return;

  const configured = pendingAction.order.lingyueSecondOrder;
  const secondAbility = configured === undefined ? ability : getAbility(configured.abilityId);
  if (!isLingyueSecondActionAbility(secondAbility)) return;
  const chainStatus = actor.statuses.find(status => status.statusId === "lingyueMoonChain");
  if (chainStatus === undefined) return;

  const secondOrder: RoundOrder = {
    actorId: actor.id,
    abilityId: secondAbility.id,
    ...(configured?.targetIds === undefined
      ? (pendingAction.order.targetIds === undefined ? {} : { targetIds: [...pendingAction.order.targetIds] })
      : { targetIds: [...configured.targetIds] }),
    ...(configured?.targetAbilityId === undefined
      ? (pendingAction.order.targetAbilityId === undefined ? {} : { targetAbilityId: pendingAction.order.targetAbilityId })
      : { targetAbilityId: configured.targetAbilityId }),
  };
  pending.push({
    order: secondOrder,
    index,
    forcedNext: true,
    isLingyueSecondOrder: true,
    lingyueMoonChainSourceId: chainStatus.sourceId,
    ...(chainStatus.sourceSkillId === undefined ? {} : { lingyueMoonChainSourceSkillId: chainStatus.sourceSkillId }),
    ...(chainStatus.persistentAfterAction === true ? { lingyueMoonChainPersistent: true } : {}),
  });
}

/** Writes status fields that a plain AbilityEffect cannot express after a Lingyue active skill resolves. */
export function applyLingyuePostActionStatuses(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const key = lingyueAbilityKey(ability.id);
  const actorState = actor.toState();
  const lingyue = lingyueBattleStateOf(actor);
  // Qinghui Chixiao I: after a Yuezhou spell, 50% chance to gain Yaoling, at most 3 times per battle.
  const isMoonCurse = key === "moonStrike" || key === "moonGuard" || key === "moonChain"
    || ability.nativeSkillId === 3602 || ability.nativeSkillId === 3615;
  if (isMoonCurse && lingyue !== undefined && hasLingyueStarSkill(actorState, 13069)
    && (lingyue.medicineSpiritUses ?? 0) < 3 && !actor.hasStatus("lingyueMedicineSpirit")
    && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, 13069, "medicine-spirit", 5_000)) {
    lingyue.medicineSpiritUses = (lingyue.medicineSpiritUses ?? 0) + 1;
    const status: StatusInstance = { statusId: "lingyueMedicineSpirit", sourceId: actor.id,
      remainingRounds: MEDICINE_SPIRIT_ROUNDS, sourceSkillId: "star-talent.13069" };
    actor.applyStatusInstance(status);
    emitStarTalentStatusApplied(collector, actionId, actor.id, actor, status);
  }
  if (key === undefined) return;
  const evaluation = evaluateStarTalentLingyue({
    actor: actorState,
    talentIds: actorState.starTalentIds,
    pageId: actorState.starTalentPageId,
    abilityId: ability.id,
    ability,
    state: lingyueActionStateView(lingyue, actionId, ability.id),
    isMonsterBattle: battle.mode === "pve",
    roundNumber: battle.round,
    friendlyOutputSectCount: friendlyOutputSectCountFor(battle, actor.side),
  });
  // Liuguang Biyou I: the caster's own Lianjue carries the weakness; when the caster targets itself, keep only this one.
  const ownChain = key === "moonChain" && actor.isActive()
    && (actorState.starTalentIds ?? []).some(id => starTalentEffectId(id) === 13145);
  const applyToActiveTargets = (effect: Extract<AbilityEffect, { kind: "status" }>): void => {
    for (const target of targets) {
      if (!target.isActive() || ownChain && target === actor) continue;
      applyStatus(battle, collector, actionId, actor.id, target, effect, random, rules, ability);
    }
  };

  if (key === "moonChain") {
    // BUFF 463 is granted by Lianjue itself; 13048 only changes persistence and weakness, and 13145
    // additionally gives the caster a three-round status.
    applyToActiveTargets({
      kind: "status",
      statusId: "lingyueMoonChain",
      remainingRounds: 3,
      incomingDamageBonusBps: evaluation.moonChainIncomingDamageBonusBps,
      sealVulnerabilityBps: evaluation.moonChainSealVulnerabilityBps,
      secondActionPending: true,
      ...(evaluation.moonChainPersistentAfterAction ? { persistentAfterAction: true } : {}),
    });
    if (ownChain) {
      applyStatus(battle, collector, actionId, actor.id, actor, {
        kind: "status",
        statusId: "lingyueMoonChain",
        remainingRounds: 3,
        incomingDamageBonusBps: 2_000,
        sealVulnerabilityBps: 2_000,
        secondActionPending: true,
      }, random, rules, ability);
    }
    // Observed in the reference game: the caster's Guwu (468) disappears after every Lianjue cast.
    if (lingyue?.guwuUntilRound !== undefined && lingyue.guwuUntilRound >= battle.round) {
      lingyue.guwuUntilRound = undefined;
      applyGuwuEnded(collector, actionId, actor);
    }
    return;
  }

  if (key === "baiJie") {
    applyToActiveTargets({
      kind: "status",
      statusId: "lingyueBaiJie",
      remainingRounds: 1,
      criticalChanceBonusBps: 1_000 + evaluation.currentRoundCriticalChanceBonusBps,
    });
  }
}

export function resolveStarTalentLingyueAtRoundStart(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  side?: SideId,
): void {
  for (const unit of battle.units) {
    if (!unit.isActive() || side !== undefined && unit.side !== side) continue;
    const state = unit.toState();
    if (lingyuePathForPage(state.starTalentPageId) === undefined) continue;
    const lingyue = ensureLingyueBattleStateOf(unit);
    if (lingyue === undefined) continue;
    const actionId = `r${battle.round}-star-talent-lingyue-entry-${unit.id}`;
    const result = applyLingyueRoundStart(lingyue, state, {
      roundNumber: battle.round,
      pageId: state.starTalentPageId,
      talentIds: state.starTalentIds,
      markId: lingyue.automaticMarkId,
      // The shape of the entry Lingyin is random; the roll is only written to the random source, with no separate chance event.
      roll: (checkId, probabilityBps) => readRoll(random, {
        round: battle.round, actionId, sourceId: unit.id, targetId: unit.id, checkId: `star-talent.${checkId}`,
      }) < probabilityBps,
    });
    if (result.gainedMarks.length === 0) continue;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: unit.id,
      targetId: unit.id,
      checkId: "star-talent.lingyue.entry-mark",
      probabilityBps: BASIS_POINTS,
      rollBps: 0,
      success: true,
    });
  }
}

export function resolveStarTalentLingyueAtRoundEnd(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  for (const unit of battle.units) {
    if (!unit.isActive()) continue;
    const state = unit.toState();
    if (lingyuePathForPage(state.starTalentPageId) === undefined) continue;
    const lingyue = ensureLingyueBattleStateOf(unit);
    if (lingyue === undefined) continue;
    const actionId = `r${battle.round}-star-talent-lingyue-end-${unit.id}`;
    const result = applyLingyueRoundEnd(lingyue, state, {
      roundNumber: battle.round,
      pageId: state.starTalentPageId,
      talentIds: state.starTalentIds,
      markId: lingyue.automaticMarkId,
      roll: (checkId, probabilityBps) => {
        const rollBps = readRoll(random, {
          round: battle.round,
          actionId,
          sourceId: unit.id,
          targetId: unit.id,
          checkId: `star-talent.${checkId}`,
        });
        const success = rollBps < probabilityBps;
        collector.emit({
          type: "ChanceRolled",
          actionId,
          sourceId: unit.id,
          targetId: unit.id,
          checkId: `star-talent.${checkId}`,
          probabilityBps,
          rollBps,
          success,
        });
        return success;
      },
    });
    if (result.gainedRage > 0) gainRage(collector, unit, unit.id, result.gainedRage, actionId);
    if (lingyue.guwuUntilRound === battle.round) applyGuwuEnded(collector, actionId, unit);
  }
}

/**
 * Xuhu lifecycle within the round: if this action knocks out no enemy, the caster falls at round end;
 * once a target is knocked out the status is marked triggeredDowned during damage resolution and does not fall again.
 */
export function resolveLingyueVoidGuardAtRoundEnd(
  battle: Battle,
  collector: EventCollector,
): void {
  for (const unit of battle.units) {
    if (!unit.isActive()) continue;
    const status = unit.statuses.find((entry): entry is Extract<StatusInstance, { statusId: "lingyueVoidGuard" }> => (
      entry.statusId === "lingyueVoidGuard"
    ));
    if (status === undefined || status.forceDownAtRoundEnd !== true || status.triggeredDowned === true) continue;
    const actionId = `r${battle.round}-lingyue-void-guard-${unit.id}`;
    const transition = unit.forceDown();
    if (transition !== null) {
      emitDefeatTransition(unit, transition, actionId, collector, actionId, status.sourceId);
    }
    unit.applyStatusInstance({ ...status, triggeredDowned: true });
    emitStarTalentStatusApplied(collector, actionId, status.sourceId, unit, { ...status, triggeredDowned: true });
  }
}
