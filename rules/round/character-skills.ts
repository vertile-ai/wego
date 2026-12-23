import { getAbility } from "../abilities";
import { Battle } from "../battle";
import { statusIsDispellable, statusIsNegative } from "../status-classes";
import { BASIS_POINTS, calculateHealing, type CombatRulesConfig } from "../rules";
import { BattleUnit, HeroUnit, type ResourceRestoreOptions } from "../unit";
import { BUFF_BLOCK_ROUNDS, CHARACTER_SKILL_COOLDOWN_ROUNDS, HUNTER_MARK_ROUNDS, JINXUAN_STRATEGY_ABILITY_ID, LIGHT_SLEEP_ROUNDS, LINGER_LOW_HP_HEAL_BPS, LINGER_LOW_HP_THRESHOLD_BPS, LINGER_PASSIVE_COOLDOWN_ROUNDS, LINGER_SACRIFICE_HEAL_MULTIPLIER_BPS, LINGER_SACRIFICE_HP_BPS, LINGSHA_DAMAGE_BPS, LINGSHA_LOW_HP_OUTPUT_BONUS_BPS, LINGSHA_LOW_HP_THRESHOLD_BPS, LINGSHA_SUMMON_DAMAGE_BPS, MENGLI_SEALED_REGEN_BPS, RECALL_PENALTY_BPS, SWORD_ARRAY_ROUNDS, XIA_FURY_RAGE, XIA_FURY_ROUNDS, XIA_TAUNT_ROUNDS, XIAOYAO_RAGE_STEAL } from "../character-skills";
import { hasNativeTrait, nativeTraitDamageDealtBps, nativeTraitDamageReductionBps } from "../native-character-traits";
import type { AbilityDefinition, AbilityEffect, AbilityId, ActionSkipReason, CharacterId, RoundOrder, UnitId } from "../types";
import { applyDamage } from "./damage";
import { applyResolvedHeal } from "./healing";
import { type EventCollector, type PendingAction, type RandomSource, SWORD_ARRAY_BLOCKED_STATUS_IDS, characterOf, traitOf } from "./shared";
import { hasSupportStarTalentSkill } from "./star-talent-support";
import { applyStatus, emitStatusRemovals } from "./status";

/** Jinxuan's recall (guomu buwang) ignores basic attacks, defend and items. */
const RECALL_IGNORED_ABILITY_IDS: ReadonlySet<AbilityId> = new Set([
  "basicAttack",
  "defend",
  "useItem",
]);

export function characterSkillSkipReason(
  battle: Battle,
  actor: BattleUnit,
  ability: AbilityDefinition,
): ActionSkipReason | undefined {
  if (ability.characterId === undefined) {
    return undefined;
  }
  // Jinxuan's strategy (yunchou weiwo) can only be attached to a sect command; it is not a standalone action.
  if (ability.id === JINXUAN_STRATEGY_ABILITY_ID || !(actor instanceof HeroUnit)) {
    return "unavailable-ability";
  }
  return (actor.characterSkillReadyRound ?? 0) > battle.round ? "character-skill-cooldown" : undefined;
}

export function gainRage(collector: EventCollector, unit: BattleUnit, sourceId: UnitId, amount: number, actionId?: string,
  options?: ResourceRestoreOptions): void {
  const change = unit.restoreRage(amount, options);
  if (change.after > change.before) {
    collector.emit({
      type: "RageGained",
      ...(actionId === undefined ? {} : { actionId }),
      sourceId,
      targetId: unit.id,
      amount: change.after - change.before,
      rageBefore: change.before,
      rageAfter: change.after,
    });
  }
}

export function clearPvpTauntAfterHostileAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
): void {
  if (battle.mode !== "pvp" || ability.targetSide !== "enemy") return;
  const removed = actor.removeStatuses((status) => {
    if (status.statusId !== "taunted") return false;
    const source = battle.findUnit(status.sourceId);
    return source === undefined || !hasSupportStarTalentSkill(source, 9554);
  });
  emitStatusRemovals(collector, actionId, actor.id, actor.id, removed);
}

/** Lingsha's low-HP bonus and Xia's righteous fury: raise damage dealt and healing done. */
export function characterOutputBonusBps(source: BattleUnit): number {
  const lingsha = characterOf(source) === "han-lingsha"
    && source instanceof HeroUnit
    && source.isBelowHp(LINGSHA_LOW_HP_THRESHOLD_BPS)
    ? LINGSHA_LOW_HP_OUTPUT_BONUS_BPS
    : 0;
  const fury = source.statuses.reduce(
    (total, status) => status.statusId === "righteousFury" ? total + status.bonusBps : total,
    0,
  );
  return lingsha + fury;
}

/** Keep character output, target vulnerability and protection in their respective stages. */
export function characterDamageModifiersFor(
  battle: Battle,
  source: BattleUnit,
  target: BattleUnit,
  actionId: string | undefined,
): { outgoing: number; incoming: number; reduction: number } {
  const incoming = target.statuses.reduce((total, status) => (
    status.statusId === "hunterMark"
      ? total + status.damageTakenBonusBps
      : total
  ), 0);
  const reduction = target.statuses.reduce((total, status) => (
    status.statusId === "swordArray" ? total + status.damageReductionBps : total
  ), 0);
  const recallPenalty = actionId !== undefined && battle.recallPenalties.has(`${actionId}|${target.id}`)
    ? -RECALL_PENALTY_BPS
    : 0;
  const sourceTrait = traitOf(source);
  const traitOutgoing = hasNativeTrait(sourceTrait)
    ? nativeTraitDamageDealtBps(sourceTrait, { rage: source.rage, hp: source.hp, maxHp: source.baseStats.maxHp })
    : 0;
  const targetTrait = traitOf(target);
  const traitReduction = hasNativeTrait(targetTrait)
    ? nativeTraitDamageReductionBps(targetTrait, { hp: target.hp, maxHp: target.baseStats.maxHp })
    : 0;
  return {
    outgoing: recallPenalty + characterOutputBonusBps(source) + traitOutgoing,
    incoming,
    reduction: reduction + traitReduction,
  };
}

/** Recall: every skill an enemy uses on Jinxuan is recorded; using the same skill two rounds in a row penalizes that action. */
export function recordJinxuanRecall(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
): void {
  if (RECALL_IGNORED_ABILITY_IDS.has(ability.id)) {
    return;
  }
  for (const target of targets) {
    if (
      !(target instanceof HeroUnit)
      || target.characterId !== "xiahou-jinxuan"
      || target.side === actor.side
    ) {
      continue;
    }
    if (target.recallAbility(actor.id, ability.id, battle.round)) {
      battle.recallPenalties.add(`${actionId}|${target.id}`);
      collector.emit({
        type: "CharacterPassiveTriggered",
        actionId,
        sourceId: target.id,
        targetId: actor.id,
        characterId: "xiahou-jinxuan",
      });
    }
  }
}

/** Strategy: after Jinxuan's action, the targeted ally's action moves to the front of the queue. */
export function applyJinxuanStrategy(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  order: RoundOrder,
  pending: PendingAction[],
): void {
  if (
    order.planAllyId === undefined
    || !(actor instanceof HeroUnit)
    || actor.characterId !== "xiahou-jinxuan"
    || (actor.characterSkillReadyRound ?? 0) > battle.round
    || actor.actionSkipReason(getAbility(JINXUAN_STRATEGY_ABILITY_ID)) !== undefined
  ) {
    return;
  }
  const ally = battle.findUnit(order.planAllyId);
  const allyAction = pending.find((entry) => entry.order.actorId === order.planAllyId);
  if (ally === undefined || allyAction === undefined || ally.side !== actor.side || ally.id === actor.id) {
    return;
  }
  wakeFromLightSleep(collector, actionId, actor.id, ally);
  allyAction.forcedNext = true;
  actor.characterSkillReadyRound = battle.round + CHARACTER_SKILL_COOLDOWN_ROUNDS;
  collector.emit({ type: "ActionPlanned", actionId, actorId: actor.id, allyId: ally.id });
}

export function wakeFromLightSleep(collector: EventCollector, actionId: string, sourceId: UnitId, unit: BattleUnit): void {
  emitStatusRemovals(
    collector,
    actionId,
    sourceId,
    unit.id,
    unit.removeStatuses((status) => status.statusId === "lightSleep"),
  );
}

/** Linger's Nuwa bloodline: when damage leaves HP below 30%, heal 12% max HP; built-in cooldown of 10 rounds. */
export function applyLingerBloodline(battle: Battle, collector: EventCollector, actionId: string, unit: BattleUnit,
  rules: CombatRulesConfig): void {
  if (
    !(unit instanceof HeroUnit)
    || unit.characterId !== "zhao-linger"
    || !unit.isBelowHp(LINGER_LOW_HP_THRESHOLD_BPS)
    || (unit.characterPassiveReadyRound ?? 0) > battle.round
  ) {
    return;
  }
  unit.characterPassiveReadyRound = battle.round + LINGER_PASSIVE_COOLDOWN_ROUNDS;
  collector.emit({ type: "CharacterPassiveTriggered", actionId, sourceId: unit.id, targetId: unit.id, characterId: "zhao-linger" });
  applyResolvedHeal(
    collector,
    actionId,
    unit.id,
    unit,
    passiveHealAmount(unit, Math.floor(unit.baseStats.maxHp * LINGER_LOW_HP_HEAL_BPS / BASIS_POINTS), rules),
    0,
  );
}

/** Comrade fury: when an allied hero falls, an active Xia on the field gains rage and a one-time buff. */
export function applyXiaFury(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  fallen: BattleUnit,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  for (const unit of battle.unitsOn(fallen.side)) {
    if (unit.id === fallen.id || characterOf(unit) !== "xia" || !unit.isActive()) {
      continue;
    }
    collector.emit({ type: "CharacterPassiveTriggered", actionId, sourceId: unit.id, targetId: fallen.id, characterId: "xia" });
    gainRage(collector, unit, unit.id, XIA_FURY_RAGE);
    applyStatus(
      battle,
      collector,
      actionId,
      unit.id,
      unit,
      { kind: "status", statusId: "righteousFury", remainingRounds: XIA_FURY_ROUNDS },
      random,
      rules,
    );
  }
}

/** Character passive heals (trait regen, Nuwa bloodline, dream weaving) ignore healing power but do use the target's healing received modifiers (healing reduction, hunt marks and so on). */
export function passiveHealAmount(unit: BattleUnit, amount: number, rules: CombatRulesConfig): number {
  return calculateHealing({ basePower: amount, healingPowerBps: 0,
    healingReceivedBps: unit.effectiveStats().healingReceivedBps ?? 0 }, rules);
}

/** Mengli's dream weaving: if under a seal-type status at round end (the caller checks before statuses expire), restore 3% max HP and MP. */
export function applyMengliDreamWeaving(collector: EventCollector, unit: BattleUnit, rules: CombatRulesConfig): void {
  if (characterOf(unit) !== "liu-mengli" || !unit.isActive()) {
    return;
  }
  const actionId = "round-end";
  collector.emit({ type: "CharacterPassiveTriggered", actionId, sourceId: unit.id, targetId: unit.id, characterId: "liu-mengli" });
  applyResolvedHeal(
    collector,
    actionId,
    unit.id,
    unit,
    passiveHealAmount(unit, Math.floor(unit.baseStats.maxHp * MENGLI_SEALED_REGEN_BPS / BASIS_POINTS), rules),
    0,
  );
  const mana = unit.restoreMp(Math.floor(unit.baseStats.maxMp * MENGLI_SEALED_REGEN_BPS / BASIS_POINTS));
  if (mana.after > mana.before) {
    collector.emit({
      type: "ManaRestored",
      actionId,
      sourceId: unit.id,
      targetId: unit.id,
      amount: mana.after - mana.before,
      mpBefore: mana.before,
      mpAfter: mana.after,
    });
  }
}

export function applyCharacterSkill(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  characterId: CharacterId,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const target = targets[0];
  if (target === undefined) {
    return;
  }
  const status = (
    statusId: Extract<AbilityEffect, { kind: "status" }>["statusId"],
    remainingRounds: number,
  ): void => applyStatus(
    battle,
    collector,
    actionId,
    actor.id,
    target,
    { kind: "status", statusId, remainingRounds },
    random,
    rules,
  );

  switch (characterId) {
    case "yun-tianhe":
      status("hunterMark", HUNTER_MARK_ROUNDS);
      return;
    case "murong-ziying":
      emitStatusRemovals(
        collector,
        actionId,
        actor.id,
        target.id,
        target.removeStatuses((current) => SWORD_ARRAY_BLOCKED_STATUS_IDS.has(current.statusId)),
      );
      status("swordArray", SWORD_ARRAY_ROUNDS);
      return;
    case "xiahou-jinxuan":
      return;
    case "li-xiaoyao":
      applyXiaoyaoCloudHand(collector, actionId, actor, target);
      return;
    case "zhao-linger": {
      const cost = Math.floor(actor.hp * LINGER_SACRIFICE_HP_BPS / BASIS_POINTS);
      const sacrifice = cost > 0
        ? applyDamage(battle, collector, {
            actionId,
            sourceId: actor.id,
            targetId: actor.id,
            damageKind: "direct",
            basePower: cost,
            trigger: "self-sacrifice",
          }, random, rules)
        : null;
      const spent = sacrifice === null ? 0 : sacrifice.hpBefore - sacrifice.hpAfter;
      const negatives = target.statuses.filter((current) => statusIsNegative(current) && statusIsDispellable(current));
      const newest = negatives[negatives.length - 1];
      if (newest !== undefined) {
        emitStatusRemovals(
          collector,
          actionId,
          actor.id,
          target.id,
          target.removeStatusInstance(newest),
        );
      }
      const healingReceivedBps = target.effectiveStats().healingReceivedBps ?? 0;
      const heal = Math.max(0, Math.floor(
        spent * LINGER_SACRIFICE_HEAL_MULTIPLIER_BPS / BASIS_POINTS
          * (BASIS_POINTS + healingReceivedBps) / BASIS_POINTS,
      ));
      applyResolvedHeal(collector, actionId, actor.id, target, heal, 0, undefined, undefined, healingReceivedBps);
      return;
    }
    case "han-lingsha": {
      const ratioBps = target.kind === "summon" ? LINGSHA_SUMMON_DAMAGE_BPS : LINGSHA_DAMAGE_BPS;
      applyDamage(battle, collector, {
        actionId,
        sourceId: actor.id,
        targetId: target.id,
        damageKind: "direct",
        basePower: Math.max(1, Math.floor((target.baseStats.hpPercentBasis ?? target.baseStats.maxHp) * ratioBps / BASIS_POINTS)),
      }, random, rules);
      if (target.isActive()) {
        status("buffBlocked", BUFF_BLOCK_ROUNDS);
      }
      return;
    }
    case "liu-mengli":
      status("lightSleep", LIGHT_SLEEP_ROUNDS);
      return;
    case "xia":
      status("taunted", XIA_TAUNT_ROUNDS);
      return;
  }
}

/** Xiaoyao's cloud hand (feilong tanyunshou): steals the most recently gained regular buff; with no regular buff, steals 20 rage. */
function applyXiaoyaoCloudHand(
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  target: BattleUnit,
): void {
  // Only regular buffs can be stolen; special buffs from rage skills, equipment, sets, summons and passives cannot.
  const buffs = target.statuses.filter((status) => status.stealable === true && statusIsDispellable(status));
  const newest = buffs[buffs.length - 1];
  if (newest !== undefined) {
    const [stolen] = target.removeStatusInstance(newest);
    if (stolen === undefined) {
      return;
    }
    if (actor.hasStatus("buffBlocked")) {
      emitStatusRemovals(collector, actionId, actor.id, target.id, [stolen]);
      collector.emit({
        type: "StatusBlocked",
        actionId,
        sourceId: target.id,
        targetId: actor.id,
        statusId: stolen.statusId,
        reason: "buff-blocked",
      });
      return;
    }
    actor.applyStatusInstance(stolen);
    collector.emit({
      type: "StatusTransferred",
      actionId,
      sourceId: actor.id,
      targetId: target.id,
      transferredTargetId: actor.id,
      statusId: stolen.statusId,
      sourceSkillId: stolen.sourceSkillId,
      statusSourceId: stolen.sourceId,
      remainingRounds: stolen.remainingRounds,
      ...(stolen.statusId === "shield" ? { amount: stolen.amount } : {}),
    });
    return;
  }

  const drained = Math.min(XIAOYAO_RAGE_STEAL, target.rage);
  if (drained > 0) {
    const change = target.spendRage(drained);
    collector.emit({
      type: "RageDrained",
      actionId,
      sourceId: actor.id,
      targetId: target.id,
      amount: change.before - change.after,
      rageBefore: change.before,
      rageAfter: change.after,
    });
  }
  gainRage(collector, actor, target.id, XIAOYAO_RAGE_STEAL);
}
