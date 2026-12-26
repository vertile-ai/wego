import { starTalentEffectId } from "../star-talents";
import { passive } from "../treasures";
import { rollSummonChance } from "./summon-skill-effects";
import { getAbility } from "../abilities";
import { reviveHpAtSkillLevel, skillCurveScale, unitSkillLevel } from "../skill-level";
import { Battle } from "../battle";
import { statusIsDispellable, statusIsPositive } from "../status-classes";
import { isGhostCreature } from "../summon-skills";
import { hasSealStarSkill } from "../star-talent-seal";
import { evaluateStarTalentLingyue, lingyueActionStateView } from "../star-talent-lingyue";
import { evaluateStarTalentSupport, isPutuoSpirit } from "../star-talent-support";
import { BASIS_POINTS, calculateHealing, DEFAULT_COMBAT_RULES, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, AbilityId, StatusInstance, UnitId } from "../types";
import { characterOutputBonusBps } from "./character-skills";
import { applyDamage } from "./damage";
import { equipmentPassivesOf, rollRuneDestiny } from "./equipment";
import { lingyueBattleStateOf } from "./lingyue";
import { applyGhostChildShield, canReceiveCelestialHealing } from "./rune-destiny";
import { ALCOHOL_ONLY_STATUS_IDS, type EventCollector, type RandomSource, actionSkillId, amountIsPositive, clamp, deterministicRoll, friendlyOutputSectCountFor, oppositeSide, readRoll } from "./shared";
import { cleanseNonSealDebuffs } from "./star-burst";
import { starTalentRoll } from "./star-talent-physical";
import { emitStarTalentStatusApplied } from "./star-talent-seal";
import { gainStarHarvestShield } from "./star-talent-seal-nodes";
import { applyPutuoSectRevive, applyStarTalentHealingFollowUps, applyWuliangFormulaBenediction, applyWuliangSectRevive, attachPutuoLotus } from "./star-talent-support";
import { applyStatus, emitDefeatTransition, emitStatusRemovals, isSealTypeStatusId } from "./status";
import { nascentSectHealingReceivedBps } from "./nascent-sect-passives";
import { give } from "./native-helpers";

// Star talent heal crit multiplier; the default damage crit multiplier is DEFAULT_CRITICAL_MULTIPLIER_BPS.
const STAR_TALENT_HEAL_CRITICAL_MULTIPLIER_BPS = 15_000;

// Extra targets beyond four granted by a talent do not further reduce the heal.
export const WULIANG_GROUP_HEAL_BPS = [10_000, 8_500, 7_500, 6_500];

interface HealingOutcome {
  restoredAmount: number;
  overflowAmount: number;
}

export function applyResolvedHeal(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  amount: number,
  injuryAmount: number,
  basePower?: number,
  healingPowerBps?: number,
  healingReceivedBps?: number,
  healSource?: "lifesteal",
): HealingOutcome {
  if (target.hasStatus("lingeringMelody")) {
    collector.emit({ type: "HealPrevented", actionId, sourceId, targetId: target.id,
      amount, reason: "healing-blocked" });
    return { restoredAmount: 0, overflowAmount: 0 };
  }
  const eclipse = target.statuses.find(status => status.statusId === "formationEclipse");
  if (eclipse && target.isActive()) {
    collector.emit({ type: "HealPrevented", actionId, sourceId, targetId: target.id, amount, reason: "healing-blocked" });
    if (amount > 0 && !eclipse.firstHealConverted) {
      target.applyStatusInstance({ ...eclipse, firstHealConverted: true });
      // Deduct half the resolved heal once, without a second attack or mitigation roll.
      const loss = Math.floor(amount / 2);
      const result = target.applyDamage(loss, { actionId, sourceId: eclipse.sourceId, damageTags: [] });
      if (result) {
        const event = collector.emit({ type: "DamageApplied", actionId, sourceId: eclipse.sourceId, targetId: target.id,
          damageKind: "direct", damageOrigin: "passive", trigger: "healing-reversal", basePower: loss, amount: loss,
          hpBefore: result.hpBefore, hpAfter: result.hpAfter });
        if (result.transition) emitDefeatTransition(target, result.transition, event.eventId, collector, actionId, eclipse.sourceId);
      }
    }
    return { restoredAmount: 0, overflowAmount: 0 };
  }
  if (!target.isTargetable()) return { restoredAmount: 0, overflowAmount: 0 };
  // Injury first: the raised HP cap must be available to the same heal.
  emitInjuryRestore(collector, actionId, sourceId, target, injuryAmount);
  const resolution = target.applyHeal(amount);
  if (!resolution) {
    return { restoredAmount: 0, overflowAmount: 0 };
  }
  const restoredAmount = resolution.hpAfter - resolution.hpBefore;

  collector.emit({
    type: "HealApplied",
    actionId,
    sourceId,
    targetId: target.id,
    amount: resolution.hpAfter - resolution.hpBefore,
    hpBefore: resolution.hpBefore,
    hpAfter: resolution.hpAfter,
    ...(basePower === undefined ? {} : { basePower }),
    ...(healingPowerBps === undefined ? {} : { healingPowerBps }),
    ...(healingReceivedBps === undefined ? {} : { healingReceivedBps }),
    ...(healSource === undefined ? {} : { healSource }),
  });

  const overflowAmount = Math.max(0, amount - restoredAmount);
  // Duocui brown crystal: overflow from star power and skill healing turns into a star shield; items and natural round-end recovery do not count.
  if (overflowAmount > 0 && hasSealStarSkill(target, 9716)) {
    const abilityId = actionSkillId(collector, actionId, sourceId);
    if (abilityId !== undefined && !getAbility(abilityId).tags.includes("item")) gainStarHarvestShield(collector, actionId, target, overflowAmount);
  }
  return { restoredAmount, overflowAmount };
}

export function applyHeal(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  basePower: number,
  rules: CombatRulesConfig,
  additionalHealingPowerBps = 0,
  random?: RandomSource,
  injuryAmount = 0,
  healSource?: "lifesteal",
  supportContext?: {
    firstRegenerationTick?: boolean;
    sourceAbilityId?: AbilityId;
    maximumRecoveryAmount?: number;
    // Active healing from skills and special skills; the Yewu Yang destiny only applies to this kind.
    activeSkillHeal?: boolean;
    wuliangTargetCount?: number;
  },
): HealingOutcome {
  const source = battle.getUnit(sourceId);
  const sourceStats = source.effectiveStats();
  const targetStats = target.effectiveStats();
  // Normal skills take the native abilityId from ActionStarted; the round-end Lianhua Dushi takes it back from
  // the sourceSkillId stored on the regeneration status, so healing over time is not mistaken for
  // a new player order.
  const regenerationSource = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "regeneration" }> => (
    status.statusId === "regeneration" && status.sourceId === sourceId && status.sourceSkillId !== undefined
  ));
  const sourceAbilityId = supportContext?.sourceAbilityId
    ?? actionSkillId(collector, actionId, sourceId)
    ?? regenerationSource?.sourceSkillId as AbilityId | undefined;
  const sourceAbility = sourceAbilityId === undefined ? undefined : getAbility(sourceAbilityId);
  const selectedTargets = collector.events.find((event) => (
    event.type === "TargetsSelected" && event.actionId === actionId
  ));
  const isSelectedTarget = selectedTargets?.type === "TargetsSelected"
    && selectedTargets.targetIds[0] === target.id;
  const regenerationTick = supportContext?.firstRegenerationTick !== undefined;
  const isLotusFirstRound = supportContext?.firstRegenerationTick === true
    && regenerationSource !== undefined
    && sourceAbilityId?.endsWith("_rain_touch") === true;
  // 9001 only adds to the first tick of "this use"; Lianhua Dushi added by star talents does not reuse the interval.
  const roundsSinceLotus = source.starTalentBattle.putuoLastLotusUseRound === battle.round
    ? source.starTalentBattle.putuoLotusIdleRounds
    : undefined;
  const sourceSupport = sourceAbilityId === undefined
    ? undefined
    : evaluateStarTalentSupport({
        actor: source.toState(),
        target: target.toState(),
        talentIds: source.toState().starTalentIds,
        pageId: source.toState().starTalentPageId,
        abilityId: sourceAbilityId,
        abilityCategory: sourceAbility?.soulFormula ? "soulFormula" : sourceAbility?.sectId === undefined ? undefined : "sect",
        allies: battle.unitsOn(source.side).map(unit => unit.toState()),
        isMonsterBattle: battle.mode === "pve",
        isPlayerBattle: battle.mode === "pvp",
        isNight: (source.entryTime ?? battle.time).isNight,
        isHealingAction: true,
        // 9000, 9001 and 9028 refer to the first round of the Lianhua Dushi status, not the first use of the skill.
        isFirstUse: isLotusFirstRound,
        isSelectedTarget,
        // A trigger from this very round is not a cooldown: other targets of the same Zebei Cangsheng still roll on their own.
        wuliangSharedBreathLuohanOnCooldown: (cooldownUntil => cooldownUntil >= battle.round && cooldownUntil < battle.round + 5)(
          source.starTalentBattle.wuliangSharedBreathLuohanCooldownUntilRound ?? 0),
        roundsSinceLotus,
        targetCurrentHpBps: Math.floor(target.hp * BASIS_POINTS / Math.max(1, target.baseStats.maxHp)),
        targetIsPet: target.kind === "summon",
        // 11511 checks "Dabei Zhou" only on the round-end Lianhua Dushi heal over time; instant casts do not trigger it again.
        targetHasGreatCompassion: regenerationTick && regenerationSource !== undefined
          && target.statuses.some(status => status.statusId === "greatCompassion"),
        friendlyOutputSectCount: friendlyOutputSectCountFor(battle, source.side),
        roundNumber: battle.round,
        roll: (checkId, probabilityBps) => {
          const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
          if (match === null) return false;
          return starTalentRoll(
            battle,
            collector,
            random ?? deterministicRoll,
            actionId,
            source.id,
            target.id,
            Number(match[1]),
            match[2]!,
            probabilityBps,
          );
        },
    });
  const targetSupport = sourceAbilityId === undefined
    ? undefined
    : evaluateStarTalentSupport({
        actor: target.toState(),
        target: target.toState(),
        talentIds: target.toState().starTalentIds,
        pageId: target.toState().starTalentPageId,
        abilityId: sourceAbilityId,
        abilityCategory: sourceAbility?.soulFormula ? "soulFormula" : sourceAbility?.sectId === undefined ? undefined : "sect",
        isMonsterBattle: battle.mode === "pve",
        isPlayerBattle: battle.mode === "pvp",
        isNight: (target.entryTime ?? battle.time).isNight,
        isHealingAction: true,
        isSelectedTarget,
        targetCurrentHpBps: Math.floor(target.hp * BASIS_POINTS / Math.max(1, target.baseStats.maxHp)),
        targetIsPet: target.kind === "summon",
        roundNumber: battle.round,
    });
  // Tianshi star power: healing received from skills +20%; items do not count.
  const targetSealHealing = sourceAbility !== undefined && !sourceAbility.tags.includes("item") && hasSealStarSkill(target, 7303) ? 2_000 : 0;
  const sourceLingyueHealing = sourceAbilityId === undefined
    ? undefined
    : evaluateStarTalentLingyue({
        actor: source.toState(),
        target: target.toState(),
        talentIds: source.toState().starTalentIds,
        pageId: source.toState().starTalentPageId,
        abilityId: sourceAbilityId,
        ability: sourceAbility,
    state: lingyueActionStateView(lingyueBattleStateOf(source), actionId, sourceAbilityId),
        isMonsterBattle: battle.mode === "pve",
        targetCurrentHpBps: Math.floor(target.hp * BASIS_POINTS / Math.max(1, target.baseStats.maxHp)),
        roundNumber: battle.round,
        friendlyOutputSectCount: friendlyOutputSectCountFor(battle, source.side),
      });
  const healingPowerBps = (sourceStats.healingPowerBps ?? 0)
    + additionalHealingPowerBps
    + characterOutputBonusBps(source)
    + (healSource === undefined && source.activeStarBurst(battle.round) === "wuliang/recovery" ? RECOVERY_STAR_BURST_HEALING_BPS : 0)
    + (sourceSupport?.stats.healingPowerBonusBps ?? 0)
    + targetSealHealing
    + (sourceLingyueHealing?.healingPowerBonusBps ?? 0);
  const selfUseMedicineBonusBps = sourceAbilityId === "useItem" && target.id === source.id
    ? sourceLingyueHealing?.healingReceivedBonusBps ?? 0
    : 0;
  // Cloud seats affect skill healing only, never medicine or natural recovery.
  const skillHeal = supportContext?.activeSkillHeal || sourceAbility?.sectId || sourceAbility?.soulFormula
    || sourceAbilityId?.startsWith("rage_");
  const affectedHeal = !healSource && (skillHeal || sourceAbilityId === "useItem");
  const domain = affectedHeal ? battle.unitsOn(oppositeSide(target.side)).find(unit =>
    unit.isActive() && unit.hasStatus("heartlessDomain"))?.statuses.find(s => s.statusId === "heartlessDomain") : undefined;
  // Both the opening field and disorder reduce healing by 30% (3420).
  const reduced = affectedHeal && (target.hasStatus("disoriented")
    || (domain?.statusId === "heartlessDomain" && domain.appliedRound === battle.round));
  const rawHealingReceivedBps = (targetStats.healingReceivedBps ?? 0)
    - (reduced ? 3_000 : 0)
    + (skillHeal ? target.teamModifiers?.skillHealingReceivedBps ?? 0 : 0)
    + (targetSupport?.stats.healingReceivedBonusBps ?? 0)
    + nascentSectHealingReceivedBps(target, sourceAbilityId === "useItem")
    + (selfUseMedicineBonusBps > 0
      ? selfUseMedicineBonusBps
      : 0)
    + (sourceLingyueHealing !== undefined
      && target.hp * BASIS_POINTS < target.baseStats.maxHp * 3_000
      && (source.toState().starTalentIds ?? []).some(id => starTalentEffectId(id) === 13137)
      ? 1_000
      : 0)
    + target.statuses.reduce(
      (total, status) => status.statusId === "greatCompassion" ? total + status.healingReceivedBps : total,
      0,
    );
  // "Not affected by reduced healing" only removes negative reductions and keeps the target's own positive healing received.
  // The summon lifesteal skill ignores healing received and heals a fixed share of damage.
  const healingReceivedBps = healSource === "lifesteal" ? 0
    : sourceSupport?.stats.healingIgnoresReduction
      ? Math.max(0, rawHealingReceivedBps)
      : rawHealingReceivedBps;
  const recovery = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "setRecoveryBoost" }> => (
    status.statusId === "setRecoveryBoost"
  ));
  let adjustedBasePower = basePower;
  const weaponHealingAmount = Math.floor(
    (source.toState().weaponPhysicalAttack ?? 0)
      * ((sourceSupport?.stats.healingWeaponAttackBps ?? 0) + (sourceLingyueHealing?.healingWeaponAttackBps ?? 0))
      / BASIS_POINTS,
  );
  adjustedBasePower += weaponHealingAmount + (sourceSupport?.stats.healingBaseFlat ?? 0);
  const healPassives = equipmentPassivesOf(source);
  const bloom = healPassives.healingFlatBonus ?? 0;
  const targetCount = supportContext?.wuliangTargetCount;
  if (targetCount !== undefined) {
    const ratio = WULIANG_GROUP_HEAL_BPS[clamp(targetCount, 1, 4) - 1]!;
    adjustedBasePower = Math.round((adjustedBasePower + bloom) * ratio / BASIS_POINTS);
  }
  let recoveryMultiplierBps = BASIS_POINTS;
  if (recovery) {
    adjustedBasePower += Math.floor(source.level * recovery.levelMultiplier);
    const recoveryRollBps = readRoll(random ?? deterministicRoll, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "set-healing",
    });
    const minimumBps = Math.min(recovery.minimumMultiplierBps, recovery.maximumMultiplierBps);
    const maximumBps = Math.max(recovery.minimumMultiplierBps, recovery.maximumMultiplierBps);
    recoveryMultiplierBps = minimumBps + Math.floor(
      recoveryRollBps * (maximumBps - minimumBps + 1) / BASIS_POINTS,
    );
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "set-healing",
      probabilityBps: maximumBps - minimumBps,
      rollBps: recoveryRollBps,
      success: true,
    });
  }
  const scaledBasePower = Math.floor(adjustedBasePower * recoveryMultiplierBps / BASIS_POINTS);
  let talentScaledBasePower = scaledBasePower;
  const lotusDoubleHeal = sourceSupport?.hooks.some((hook) => (
    hook.event === "putuo-lotus-double-heal-now"
  )) === true;
  if (lotusDoubleHeal && regenerationSource !== undefined) {
    talentScaledBasePower = Math.floor(talentScaledBasePower * 2);
  }
  const minimumTalentHealingBps = sourceSupport?.stats.healingRollMinBps;
  const maximumTalentHealingBps = sourceSupport?.stats.healingRollMaxBps;
  if (minimumTalentHealingBps !== undefined && maximumTalentHealingBps !== undefined) {
    const minimumBps = Math.min(minimumTalentHealingBps, maximumTalentHealingBps);
    const maximumBps = Math.max(minimumTalentHealingBps, maximumTalentHealingBps);
    const rangeTalentId = sourceSupport?.rules.find(rule => rule.nativeSkillId === 8603)?.nativeTalentId ?? "healing-range";
    const rangeCheckId = `star-talent.${rangeTalentId}.healing-range` as `star-talent.${string}`;
    const rangeRollBps = readRoll(random ?? deterministicRoll, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: target.id,
      checkId: rangeCheckId,
    });
    const rangeMultiplierBps = minimumBps + Math.floor(
      rangeRollBps * (maximumBps - minimumBps + 1) / BASIS_POINTS,
    );
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: target.id,
      checkId: rangeCheckId,
      probabilityBps: maximumBps - minimumBps,
      rollBps: rangeRollBps,
      success: true,
    });
    talentScaledBasePower = Math.floor(talentScaledBasePower * rangeMultiplierBps / BASIS_POINTS);
  }
  // Group heals already included the weapon bonus before target scaling.
  let amount = calculateHealing({ basePower: talentScaledBasePower, healingPowerBps, healingReceivedBps }, rules)
    + (amountIsPositive(talentScaledBasePower)
      ? (targetCount === undefined ? bloom : 0) + (sourceStats.healingFlat ?? 0) + (sourceSupport?.stats.healingFlatBonus ?? 0)
      : 0);
  // Star talent heal crits share one heal crit pool with equipment Huichun; when the star talent has no equipment multiplier
  // it still uses WEGO's shared 1.5x heal crit multiplier.
  const starTalentCriticalChanceBps = sourceSupport?.stats.healingCriticalChanceBonusBps ?? 0;
  const bloomChance = healPassives.healCriticalChanceBps ?? 0;
  const secondary = selectedTargets?.type === "TargetsSelected" && !isSelectedTarget;
  const healCriticalChanceBps = amount > 0
    ? clamp((secondary ? Math.floor(bloomChance / 2) : bloomChance) + starTalentCriticalChanceBps, 0, BASIS_POINTS)
    : 0;
  if (supportContext?.activeSkillHeal === true && source.runeDestinyId === "night-witch-yang" && target.hp * 100 < target.baseStats.maxHp * 20) amount += 100;
  if (supportContext?.activeSkillHeal === true && target.runeDestinyId === "giant-spirit-yin"
    && target.hp * 100 < target.baseStats.maxHp * 30) amount = Math.floor(amount * 1.2);
  if (healCriticalChanceBps > 0) {
    const rollBps = readRoll(random ?? deterministicRoll, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "equipment.healing-bloom",
    });
    const success = rollBps < healCriticalChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "equipment.healing-bloom",
      probabilityBps: healCriticalChanceBps,
      rollBps,
      success,
    });
    if (success) {
      amount = Math.floor(
        amount * Math.max(
          BASIS_POINTS,
          healPassives.healCriticalMultiplierBps
            ?? (starTalentCriticalChanceBps > 0 ? STAR_TALENT_HEAL_CRITICAL_MULTIPLIER_BPS : BASIS_POINTS),
        ) / BASIS_POINTS,
      );
      const criticalPowerBps = sourceSupport?.stats.healingCriticalPowerBonusBps ?? 0;
      if (criticalPowerBps > 0) {
        amount = Math.floor(amount * (BASIS_POINTS + healingPowerBps + criticalPowerBps) / (BASIS_POINTS + healingPowerBps));
      }
    }
  }
  if (supportContext?.maximumRecoveryAmount !== undefined) {
    amount = Math.min(amount, supportContext.maximumRecoveryAmount);
  }
  const injuryBonusBps = sourceSupport?.stats.healingInjuryBonusBps ?? 0;
  const effectiveInjuryAmount = Math.floor((lotusDoubleHeal && regenerationSource !== undefined
    ? injuryAmount * 2
    : injuryAmount) * (BASIS_POINTS + (sourceLingyueHealing?.healingInjuryBonusBps ?? 0)) / BASIS_POINTS);
  const injuryAmountFor = (recipient: BattleUnit, healAmount: number, baseInjuryAmount: number): number => {
    const maximum = supportContext?.maximumRecoveryAmount ?? Number.POSITIVE_INFINITY;
    if (injuryBonusBps <= 0 || healAmount <= 0) return Math.min(baseInjuryAmount, maximum);
    const actualHpRoom = Math.max(0, recipient.baseStats.maxHp - recipient.hp);
    const actualHealing = Math.min(healAmount, actualHpRoom);
    return Math.min(maximum, baseInjuryAmount + Math.floor(actualHealing * injuryBonusBps / BASIS_POINTS));
  };
  const healingBlocked = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "healingBlocked" }> => (
    status.statusId === "healingBlocked"
  ));
  if (amount > 0 && healingBlocked !== undefined) {
    const redirectBps = clamp(healingBlocked.healingRedirectBps ?? 0, 0, BASIS_POINTS);
    const redirectTargets = redirectBps > 0
      ? battle.unitsOn(oppositeSide(target.side))
        .filter((unit) => unit.isActive())
        .sort((left, right) => left.id.localeCompare(right.id))
      : [];
    if (redirectTargets.length > 0) {
      const rollBps = readRoll(random ?? deterministicRoll, {
        round: battle.round,
        actionId,
        sourceId,
        targetId: target.id,
        checkId: "healing-redirect",
      });
      const redirectedTarget = redirectTargets[Math.min(
        redirectTargets.length - 1,
        Math.floor(rollBps * redirectTargets.length / BASIS_POINTS),
      )];
      const redirectedAmount = Math.floor(amount * redirectBps / BASIS_POINTS);
      const redirectedInjuryAmount = injuryAmountFor(
        redirectedTarget,
        redirectedAmount,
        Math.floor(effectiveInjuryAmount * redirectBps / BASIS_POINTS),
      );
      collector.emit({
        type: "HealRedirected",
        actionId,
        sourceId,
        targetId: target.id,
        redirectedTargetId: redirectedTarget.id,
        intendedAmount: amount,
        amount: redirectedAmount,
        redirectBps,
        rollBps,
      });
      applyResolvedHeal(
        collector,
        actionId,
        sourceId,
        redirectedTarget,
        redirectedAmount,
        redirectedInjuryAmount,
        undefined,
        undefined,
        undefined,
        healSource,
      );
      return { restoredAmount: redirectedAmount, overflowAmount: 0 };
    }
    collector.emit({
      type: "HealPrevented",
      actionId,
      sourceId,
      targetId: target.id,
      amount,
      reason: "healing-blocked",
    });
    return { restoredAmount: 0, overflowAmount: 0 };
  }
  if (amount > 0 && target.consumeHealingReversal()) {
    applyDamage(battle, collector, {
      actionId,
      sourceId,
      targetId: target.id,
      damageKind: "direct",
      basePower: amount,
      trigger: "healing-reversal",
      recordSpellMark: false,
    }, random ?? deterministicRoll, rules);
    return { restoredAmount: 0, overflowAmount: 0 };
  }
  if (amount > 0 && supportContext?.activeSkillHeal && source.side === target.side
    && !target.hasStatus("lingeringMelody") && canReceiveCelestialHealing(target, battle.round)) {
    const hpAfter = reviveFromDeath(battle, collector, actionId, sourceId, target, amount, effectiveInjuryAmount);
    if (hpAfter !== null) {
      collector.emit({ type: "HeroRevived", actionId, sourceId, targetId: target.id, hpAfter });
      return { restoredAmount: hpAfter, overflowAmount: 0 };
    }
  }
  const healing = applyResolvedHeal(
    collector,
    actionId,
    sourceId,
    target,
    amount,
    injuryAmountFor(target, amount, effectiveInjuryAmount),
    talentScaledBasePower,
    healingPowerBps,
    healingReceivedBps,
    healSource,
  );
  if (domain && amount > 0 && target.isActive() && !target.hasStatus("abnormalImmune") && !target.hasStatus("lingeringMelody")) {
    give(collector, actionId, target, { statusId: "disoriented", sourceId: domain.sourceId,
      sourceSkillId: domain.sourceSkillId, remainingRounds: 3, appliedRound: battle.round });
  }
  if (amount > 0 && target.isActive() && !target.hasStatus("lingeringMelody") && !target.hasStatus("formationEclipse")
    && supportContext?.activeSkillHeal && source.runeDestinyId === "walker-yang"
    && sourceAbility?.maximumTargets === 1 && !sourceAbility.tags.includes("rage") && !sourceAbility.tags.includes("item")
    && selectedTargets?.type === "TargetsSelected" && selectedTargets.targetIds.length === 1
    && rollRuneDestiny(battle, collector, random ?? deterministicRoll, actionId, source, target, 1_000)) {
    applyStatus(battle, collector, actionId, sourceId, target,
      { kind: "status", statusId: "defenseUp", defenseScope: "physical", amount: 200, remainingRounds: 1 },
      random ?? deterministicRoll, rules, undefined, "rune-destiny.walker-yang");
  }
  applyStarTalentHealingFollowUps(
    battle,
    collector,
    actionId,
    sourceId,
    target,
    sourceAbility,
    sourceSupport,
    isSelectedTarget,
    random ?? deterministicRoll,
    rules,
  );
  return healing;
}

export function applyCleanse(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  mode: "positive" | "negative" | "all",
  maximumStatuses?: number,
  chanceBps?: number,
  excludeStatusIds: readonly StatusInstance["statusId"][] = [],
  random?: RandomSource,
  randomSingle = false,
  includeAlcohol = false,
): void {
  const matches = (status: StatusInstance): boolean => (
    (statusIsDispellable(status) || includeAlcohol && ALCOHOL_ONLY_STATUS_IDS.has(status.statusId))
    && (includeAlcohol || !ALCOHOL_ONLY_STATUS_IDS.has(status.statusId))
    && !excludeStatusIds.includes(status.statusId)
    && (mode === "all" || statusIsPositive(status) === (mode === "positive"))
  );

  if (chanceBps === undefined) {
    let selected: StatusInstance | undefined;
    if (randomSingle) {
      const candidates = target.statuses.filter(matches);
      if (candidates.length === 0) return;
      const roll = readRoll(random ?? deterministicRoll, {
        round: battle.round, actionId, sourceId, targetId: target.id, checkId: "cleanse-selection",
      });
      selected = candidates[Math.floor(roll * candidates.length / BASIS_POINTS)];
    }
    const removed = selected === undefined ? target.removeStatuses(matches, maximumStatuses)
      : target.removeStatusInstance(selected);
    emitStatusRemovals(collector, actionId, sourceId, target.id, removed, "dispel");
    return;
  }

  const probabilityBps = clamp(chanceBps, 0, BASIS_POINTS);
  const candidates = target.statuses.filter(matches);
  let removedCount = 0;
  for (const [statusIndex, candidate] of candidates.entries()) {
    if (maximumStatuses !== undefined && removedCount >= maximumStatuses) {
      break;
    }

    const rollBps = readRoll(random ?? deterministicRoll, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "cleanse-status",
      hitIndex: statusIndex,
    });
    const success = rollBps < probabilityBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "cleanse-status",
      hitIndex: statusIndex,
      probabilityBps,
      rollBps,
      success,
    });
    if (!success) {
      continue;
    }

    const removed = target.removeStatusInstance(candidate);
    if (removed.length === 0) {
      continue;
    }
    removedCount += removed.length;
    emitStatusRemovals(collector, actionId, sourceId, target.id, removed, "dispel");
  }
}

export function applyRevive(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  effect: Extract<AbilityEffect, { kind: "revive" }>,
  random: RandomSource = deterministicRoll,
  rules: CombatRulesConfig = DEFAULT_COMBAT_RULES,
  itemSlot?: number,
): boolean {
  const reviver = battle.getUnit(sourceId);
  const reviverStarBurst = reviver.activeStarBurst(battle.round);
  // Duanhun and Quzhu Yin: normal revival cannot handle them; Ci'en revives immediately and clears both, Chanxin clears them and delays revival to round end.
  const canReviveSoulSevered = reviverStarBurst === "nanhai_putuo/compassion"
    || reviverStarBurst === "wuliang/benediction";
  // Lingyue Zidian II: if this action paid Guwu or Lingyin, targets with Duanhun or Quzhu Yin revive at round end.
  const lingyue = lingyueBattleStateOf(reviver);
  const lingyueDelaysRevive = lingyue?.lastActionId === actionId && lingyue.lastActionDelaysRevive === true;
  const hasSoulSevered = target.hasStatus("soulSevered");
  const hasBanishedYin = target.hasStatus("banishedYin");
  const soulSeveredBlocked = (hasSoulSevered || hasBanishedYin) && !canReviveSoulSevered && !lingyueDelaysRevive;
  if (target.hasStatus("reviveBlocked") || target.hasStatus("reviveCooldown") || soulSeveredBlocked) {
    collector.emit({
      type: "RevivePrevented",
      actionId,
      sourceId,
      targetId: target.id,
      reason: "revive-blocked",
    });
    return false;
  }

  const sourceAbilityId = actionSkillId(collector, actionId, sourceId);
  const sourceAbility = sourceAbilityId === undefined ? undefined : getAbility(sourceAbilityId);
  const selectedTargets = collector.events.find(event => event.type === "TargetsSelected" && event.actionId === actionId);
  const ghostChildEligible = reviver.runeDestinyId === "ghost-child-yang"
    && sourceAbility?.targetSide === "ally" && sourceAbility.maximumTargets === 1
    && !sourceAbility.tags.includes("item") && !sourceAbility.tags.includes("rage")
    && selectedTargets?.type === "TargetsSelected" && selectedTargets.targetIds.length === 1;
  // Liuli, Dabei Zhou and Lingxing after revival all use explicit status instances; Lianhua Dushi and the extra
  // Zhiyu reuse existing skill parameters, so native statuses do not pose as generic attack/defense buffs.
  const sourceSupport = sourceAbilityId === undefined
    ? undefined
    : evaluateStarTalentSupport({
        actor: reviver.toState(),
        target: target.toState(),
        talentIds: reviver.toState().starTalentIds,
        pageId: reviver.toState().starTalentPageId,
        abilityId: sourceAbilityId,
        abilityCategory: sourceAbility?.soulFormula ? "soulFormula" : sourceAbility?.sectId === undefined ? undefined : "sect",
        allies: battle.unitsOn(reviver.side).map(unit => unit.toState()),
        isMonsterBattle: battle.mode === "pve",
        isPlayerBattle: battle.mode === "pvp",
        isNight: (reviver.entryTime ?? battle.time).isNight,
        isReviveAction: true,
        isSelectedTarget: true,
        targetCurrentHpBps: 0,
        targetWasDefeated: target.condition === "downed",
        targetHasSpirit: target.statuses.some(isPutuoSpirit),
        statusIdToApply: "greatCompassion",
        putuoSoulReviveBonusAlreadyUsed: target.kind === "hero"
          && reviver.starTalentBattle.putuoSoulReviveBonusTargetIds?.includes(target.id) === true,
        targetIsPet: target.kind === "summon",
        friendlyOutputSectCount: friendlyOutputSectCountFor(battle, reviver.side),
        roundNumber: battle.round,
        roll: (checkId, probabilityBps) => {
          const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
          if (match === null) return false;
          return starTalentRoll(
            battle,
            collector,
            random,
            actionId,
            reviver.id,
            target.id,
            Number(match[1]),
            match[2]!,
            probabilityBps,
          );
        },
    });
  const sourceStats = reviver.effectiveStats();
  const reviveHealingBonusHook = sourceSupport?.hooks.find((hook) => (
    hook.event === "putuo-revive-healing-plus-two-hundred"
  ));
  const reviveHealingBonusBps = reviveHealingBonusHook?.amountBps ?? 0;
  const healingPowerBps = (sourceStats.healingPowerBps ?? 0) + (effect.healingPowerBps ?? 0)
    + (reviverStarBurst === "wuliang/recovery" ? RECOVERY_STAR_BURST_HEALING_BPS : 0)
    + (sourceSupport?.stats.healingPowerBonusBps ?? 0)
    + reviveHealingBonusBps;
  // Revival uses only the caster's healing bonus; the target's healing received and healing ban do not affect revival HP.
  // Sect and Yuhun revivals take a base from the caster's sect skill level (reviveHpAtSkillLevel), then the caster's healing power; not a share of the target's max HP.
  const fixedHp = effect.hpLevelFactor !== undefined
    ? reviveHpAtSkillLevel(effect.hpLevelFactor, unitSkillLevel(reviver, sourceAbilityId)) + (sourceStats.healingFlat ?? 0)
    : effect.hpSkillLevelCurve
    ? skillCurveScale(effect.hpAmount ?? 0, unitSkillLevel(reviver, sourceAbilityId)) + (sourceStats.healingFlat ?? 0)
    : effect.hpAmount ?? 0;
  const baseHpAmount = Math.min(
    fixedHp + Math.floor(
      target.baseStats.maxHp * clamp(effect.hpPercentBps
        ?? (effect.hpAmount === undefined && !effect.hpSkillLevelCurve && effect.hpLevelFactor === undefined ? 5_000 : 0), 0, BASIS_POINTS) / BASIS_POINTS,
    ),
    effect.maximumPerTargetLevel === undefined ? Infinity : target.level * effect.maximumPerTargetLevel,
  );
  const jade = passive(target, 2303);
  const bonus = jade && rollSummonChance(battle, collector, random, actionId, target.id, target.id, "sect-status", jade[0]) ? jade[1] : 0;
  const hpAmount = Math.floor(baseHpAmount * (BASIS_POINTS + Math.max(0, healingPowerBps)) / BASIS_POINTS * (1 + bonus / BASIS_POINTS));
  const baseInjuryAmount = Math.min(
    (effect.injuryAmount ?? 0) + Math.floor(hpAmount * (effect.injuryHpBps ?? 0) / BASIS_POINTS) + Math.floor(
      target.baseStats.maxHp * clamp(effect.injuryMaxHpBps ?? 0, 0, BASIS_POINTS) / BASIS_POINTS,
    ),
    effect.maximumInjuryPerTargetLevel === undefined ? Infinity : target.level * effect.maximumInjuryPerTargetLevel,
  );
  const injuryAmount = Math.floor(baseInjuryAmount * (BASIS_POINTS + Math.max(0, reviveHealingBonusBps)) / BASIS_POINTS);

  // Revival of Duanhun or Quzhu Yin targets by the Chanxin star burst or Lingyue Zidian II is not immediate: this action only clears
  // those statuses and records the precomputed revival values, so later actions in the round do not see an early-revived target.
  // The record lives on the target snapshot and is consumed at round end by the shared resolution entry, with no separate queue or side state.
  if ((hasSoulSevered || hasBanishedYin) && (reviverStarBurst === "wuliang/benediction" || lingyueDelaysRevive)) {
    for (const status of target.removeStatuses((status) => (
      status.statusId === "soulSevered" || status.statusId === "banishedYin"
    ))) {
      collector.emit({ type: "StatusRemoved", actionId, sourceId, targetId: target.id, statusId: status.statusId });
    }
    target.starTalentBattle = {
      ...target.starTalentBattle,
      pendingStarRevive: { sourceId, hpAmount, injuryAmount, ...(ghostChildEligible && { ghostChildEligible }),
        ...(itemSlot !== undefined && { item: { slot: itemSlot, actionId } }),
        ...(reviverStarBurst !== "wuliang/benediction" && { withoutBlessing: true }) },
    };
    // A delayed revival has not succeeded yet. Round end settles its item after revival.
    return false;
  }

  const hpAfter = reviveFromDeath(battle, collector, actionId, sourceId, target, hpAmount, injuryAmount);
  if (hpAfter === null) {
    return false;
  }
  applyWuliangFormulaBenediction(
    battle,
    collector,
    actionId,
    sourceId,
    target,
    sourceAbility,
    sourceSupport,
    random,
    rules,
  );
  applyWuliangSectRevive(battle, collector, actionId, reviver, target, sourceAbility, random, rules);
  if (reviveHealingBonusHook !== undefined && target.kind === "hero") {
    reviver.starTalentBattle.putuoSoulReviveBonusTargetIds = [
      ...(reviver.starTalentBattle.putuoSoulReviveBonusTargetIds ?? []),
      target.id,
    ];
  }
  for (const status of target.removeStatuses((status) => (
    status.statusId === "soulSevered"
    || (reviverStarBurst === "nanhai_putuo/compassion" && status.statusId === "banishedYin")
  ))) {
    collector.emit({ type: "StatusRemoved", actionId, sourceId, targetId: target.id, statusId: status.statusId });
  }
  // Chanxin star burst: on successful revival, clear non-seal debuffs and gain two rounds of Jiangsheng (same status as Jiangsheng Zhou: always revives on falling).
  if (reviverStarBurst === "wuliang/benediction") {
    cleanseNonSealDebuffs(collector, actionId, sourceId, target, false);
    give(collector, actionId, target, {
      statusId: "birthBlessing", sourceId, remainingRounds: 2, initialRounds: 2, appliedRound: battle.round, special: true,
    });
  }
  // Ci'en star burst: after a successful revival, clear all seal-type statuses on the target; Duanhun and Quzhu Yin were cleared in the previous branch.
  if (reviverStarBurst === "nanhai_putuo/compassion") {
    emitStatusRemovals(collector, actionId, sourceId, target.id,
      target.removeStatuses(entry => isSealTypeStatusId(entry.statusId) && statusIsDispellable(entry)), "dispel");
  }
  if (ghostChildEligible) applyGhostChildShield(battle, collector, actionId, reviver, target, random);

  const liuliHook = sourceSupport?.hooks.find((hook) => hook.event === "putuo-revive-liuli-now");
  if (liuliHook !== undefined) {
    const liuli: StatusInstance = {
      statusId: "damageReduction",
      sourceId,
      remainingRounds: liuliHook.remainingRounds ?? 1,
      // The text only says "damage taken is reduced" without a public magnitude; WEGO setting: 20%.
      amountBps: 2_000,
      sourceSkillId: `star-talent.${liuliHook.nativeTalentId}`,
      special: true,
    };
    target.applyStatusInstance(liuli);
    emitStarTalentStatusApplied(collector, actionId, sourceId, target, liuli);
  }
  const greatCompassionHook = sourceSupport?.hooks.find((hook) => hook.event === "putuo-revive-greatCompassion-now");
  if (greatCompassionHook !== undefined) {
    const greatCompassionDurationBonus = sourceSupport?.hooks.some((hook) => (
      hook.event === "putuo-great-compassion-plus-five"
    )) === true ? 5 : 0;
    const greatCompassion: StatusInstance = {
      statusId: "greatCompassion",
      sourceId,
      remainingRounds: (greatCompassionHook.remainingRounds ?? 3) + greatCompassionDurationBonus,
      // The text only says healing received and revival recovery increase; magnitude not public, WEGO setting: 20%.
      healingReceivedBps: 2_000,
      sourceSkillId: `star-talent.${greatCompassionHook.nativeTalentId}`,
      special: true,
    };
    target.applyStatusInstance(greatCompassion);
    emitStarTalentStatusApplied(collector, actionId, sourceId, target, greatCompassion);
  }
  const spiritHook = sourceSupport?.hooks.find((hook) => hook.event === "putuo-revive-spirit");
  if (spiritHook !== undefined && !target.hasStatus("lingXing")) {
    const lingXing: StatusInstance = {
      statusId: "lingXing",
      sourceId,
      remainingRounds: spiritHook.remainingRounds ?? 3,
      // The text only says spell defense increases; magnitude not public, WEGO setting: the fixed defense increment 300.
      magicDefenseBonus: 300,
      sourceSkillId: `star-talent.${spiritHook.nativeTalentId}`,
      special: true,
    };
    target.applyStatusInstance(lingXing);
    emitStarTalentStatusApplied(collector, actionId, sourceId, target, lingXing);
  }

  const lotusHook = sourceSupport?.hooks.find((hook) => hook.event === "putuo-revive-lotus-now");
  if (lotusHook !== undefined && lotusHook.statusId === "lotus") {
    attachPutuoLotus(battle, collector, actionId, reviver, target, random, rules);
  }
  applyPutuoSectRevive(battle, collector, actionId, reviver, target, sourceAbility, random, rules);

  // The "use Zhiyu 1 extra time" of Wuliang Biyou I reuses the values of the sect Zhiyu skill itself and
  // its healing star talent checks. This adds no healing out of nothing and does not recognize the revival as a revival again.
  const extraHealingHook = sourceSupport?.hooks.find((hook) => hook.event === "wuliang-revive-heal-now");
  if (extraHealingHook !== undefined) {
    const extraHealingAbilityId = reviver.toState().pathId === "benediction"
      ? "sect_wuliang_benediction_spring_dew"
      : "sect_wuliang_recovery_spring_dew";
    const extraHealingAbility = getAbility(extraHealingAbilityId);
    if (extraHealingAbility?.effect?.kind === "heal") {
      applyHeal(
        battle,
        collector,
        actionId,
        sourceId,
        target,
        extraHealingAbility.effect.amount,
        rules,
        extraHealingAbility.effect.healingPowerBps ?? 0,
        random,
        extraHealingAbility.effect.injuryAmount ?? 0,
        undefined,
        { sourceAbilityId: extraHealingAbilityId },
      );
    }
  }

  if (battle.mode !== "pvp") emitInjuryRestore(collector, actionId, sourceId, target, injuryAmount);
  // Summons and system units downed while Buqu is active also take the downed branch (`HeroDowned`/`SystemDowned`), so revival must record an event too.
  if (target.kind !== "nascent-spirit") {
    collector.emit({
      type: "HeroRevived",
      actionId,
      sourceId,
      targetId: target.id,
      hpAfter,
      healingPowerBps,
      injuryAfter: target.injury,
    });
  } else {
    collector.emit({
      type: "NascentSpiritRevived",
      actionId,
      sourceId,
      targetId: target.id,
      hpAfter,
      healingPowerBps,
      injuryAfter: target.injury,
    });
  }
  return true;
}

/**
 * In PvP, a downed unit's HP and injury cap both drop to zero: after revival the cap equals the injury recovered this time,
 * holds at least the revival HP, and must apply before the healing attached to revival. Other battles keep the pre-fall injury.
 */
export function reviveFromDeath(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  hpAmount: number,
  injuryAmount: number,
): number | null {
  const playerBattle = battle.mode === "pvp" && target.condition === "downed";
  const hpAfter = target.reviveFromDowned(hpAmount);
  if (hpAfter !== null) {
    target.runeBattle.revivedRound = battle.round;
    delete target.runeBattle.celestialReviveRound;
  }
  if (hpAfter !== null && playerBattle) {
    emitInjuryRestore(collector, actionId, sourceId, target, Math.max(0, injuryAmount - hpAfter));
  }
  return hpAfter;
}

export function emitInjuryRestore(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  injuryAmount: number,
): void {
  const injuryResolution = target.restoreInjury(injuryAmount);
  if (injuryResolution.after < injuryResolution.before) {
    collector.emit({
      type: "InjuryRestored",
      actionId,
      sourceId,
      targetId: target.id,
      amount: injuryResolution.before - injuryResolution.after,
      injuryBefore: injuryResolution.before,
      injuryAfter: injuryResolution.after,
    });
  }
}

export function applyManaRestore(
  _battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  effect: Extract<AbilityEffect, { kind: "manaRestore" }>,
  sourceAbility?: AbilityDefinition,
): void {
  // The text does not publish the MP boost of Shengsheng Buxi; WEGO setting: 20%.
  const lifeBreathMultiplier = sourceAbility?.id === "sect_zhenyuan_wuzhuang_heavenly_seal_star_dust_return"
    && target.hasStatus("lifeBreath") ? 1.2 : 1;
  const amount = Math.min(
    Math.floor((effect.amount + Math.floor(target.baseStats.maxMp * (effect.maxMpBps ?? 0) / BASIS_POINTS)
      + target.level * (effect.perTargetLevel ?? 0)) * lifeBreathMultiplier),
    effect.maximumPerTargetLevel === undefined ? Infinity : Math.floor(target.level * effect.maximumPerTargetLevel),
  );
  const manaChange = target.restoreMp(amount);
  if (manaChange.after <= manaChange.before) {
    return;
  }

  collector.emit({
    type: "ManaRestored",
    actionId,
    sourceId,
    targetId: target.id,
    amount: manaChange.after - manaChange.before,
    mpBefore: manaChange.before,
    mpAfter: manaChange.after,
  });
}

export function applyDrain(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  effect: Extract<AbilityEffect, { kind: "drain" }>,
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility?: AbilityDefinition,
): void {
  if (effect.excludesSystem && (target.kind === "system" || target.kind === "hero" && !target.isPlayerCharacter())) return;
  if (effect.excludesBoss && target.toState().isBoss) return;
  // Guihun Shu: ghost creatures are not affected by lifesteal.
  if (effect.restoreToSource === true && isGhostCreature(target)) {
    collector.emit({
      type: "DamagePrevented",
      actionId,
      sourceId,
      targetId: target.id,
      damageKind: "direct",
      reason: "ghost",
    });
    return;
  }

  if (effect.chanceBps !== undefined) {
    const probabilityBps = Math.min(10_000, Math.max(0, effect.chanceBps));
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "sect-status",
    });
    const success = rollBps < probabilityBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "sect-status",
      probabilityBps,
      rollBps,
      success,
    });
    if (!success) {
      if (effect.failureMaximumPerSourceLevel !== undefined) {
        applyDrain(battle, collector, actionId, sourceId, target, {
          kind: "drain", resource: effect.resource, amountBps: effect.amountBps,
          maximumPerSourceLevel: effect.failureMaximumPerSourceLevel,
        }, random, rules, sourceAbility);
      }
      return;
    }
  }

  const currentValue = effect.resource === "hp"
    ? target.hp
    : effect.resource === "mp"
      ? target.mp
      : target.rage;
  const fixedDamageBonus = effect.fixedDamageScaling === true
    ? battle.getUnit(sourceId).effectiveStats().fixedDamage ?? 0
    : 0;
  const maximumAmount = Math.min(
    effect.maximumPerSourceLevel === undefined ? Infinity : Math.floor((
      sourceAbility?.sectId === "pansi_ling" && sourceAbility.id.endsWith("_soul_thread")
        ? unitSkillLevel(battle.getUnit(sourceId), sourceAbility.id) : battle.getUnit(sourceId).level
    ) * effect.maximumPerSourceLevel),
    effect.maximumPerTargetLevel === undefined ? Infinity : target.level * effect.maximumPerTargetLevel,
  );
  const amount = Math.min(
    effect.targetAttribute === undefined ? calculateDrainAmount(currentValue, effect, fixedDamageBonus)
      : Math.max(0, Math.floor((target.toState().attributePoints?.[effect.targetAttribute] ?? 0) * (effect.attributeMultiplier ?? 1))),
    maximumAmount,
  );
  if (amount <= 0) {
    return;
  }

  if (effect.resource === "hp") {
    const resolution = applyDamage(battle, collector, {
      actionId,
      sourceId,
      targetId: target.id,
      damageKind: "direct",
      basePower: amount,
      ...(maximumAmount === Infinity ? {} : { maximumAmount }),
    }, random, rules);
    const actualAmount = resolution ? resolution.hpBefore - resolution.hpAfter : 0;
    if (effect.restoreToSource && actualAmount > 0) {
      const recovery = Math.floor(actualAmount * (effect.restoreBps ?? BASIS_POINTS) / BASIS_POINTS);
      applyHeal(battle, collector, actionId, sourceId, battle.getUnit(sourceId), recovery, rules,
        0, random, 0, undefined, { maximumRecoveryAmount: recovery });
    }
    return;
  }

  if (effect.resource === "rage") {
    const rageChange = target.spendRage(amount);
    const actualAmount = rageChange.before - rageChange.after;
    if (actualAmount <= 0) {
      return;
    }

    collector.emit({
      type: "RageDrained",
      actionId,
      sourceId,
      targetId: target.id,
      amount: actualAmount,
      rageBefore: rageChange.before,
      rageAfter: rageChange.after,
    });
    // Niuqi Chongtian: the caster gains the rage actually drained from the target.
    if (effect.restoreToSource) {
      const source = battle.getUnit(sourceId);
      const restored = source.restoreRage(actualAmount);
      if (restored.after > restored.before) {
        collector.emit({
          type: "RageGained",
          actionId,
          sourceId,
          targetId: source.id,
          amount: restored.after - restored.before,
          rageBefore: restored.before,
          rageAfter: restored.after,
        });
      }
    }
    return;
  }

  const manaChange = target.spendMp(amount);
  const actualAmount = manaChange.before - manaChange.after;
  if (actualAmount <= 0) {
    return;
  }

  collector.emit({
    type: "ManaDrained",
    actionId,
    sourceId,
    targetId: target.id,
    amount: actualAmount,
    mpBefore: manaChange.before,
    mpAfter: manaChange.after,
  });

  if (effect.restoreToSource) {
    const source = battle.getUnit(sourceId);
    const restored = source.restoreMp(actualAmount);
    if (restored.after > restored.before) {
      collector.emit({
        type: "ManaRestored",
        actionId,
        sourceId,
        targetId: source.id,
        amount: restored.after - restored.before,
        mpBefore: restored.before,
        mpAfter: restored.after,
      });
    }
  }
}

/** Target healing received: panel value plus Dabei Zhou, sources added as percentages; lifesteal and element absorption healing are scaled by this percentage. */
export function healingReceivedBpsOf(target: BattleUnit): number {
  return (target.effectiveStats().healingReceivedBps ?? 0)
    + target.statuses.reduce(
      (total, status) => status.statusId === "greatCompassion" ? total + status.healingReceivedBps : total,
      0,
    );
}

/** Scales a heal once by healing received, rounded down and never negative. */
export function withHealingReceived(amount: number, healingReceivedBps: number): number {
  return Math.max(0, Math.floor(amount * (BASIS_POINTS + healingReceivedBps) / BASIS_POINTS));
}

function calculateDrainAmount(
  currentValue: number,
  effect: Extract<AbilityEffect, { kind: "drain" }>,
  bonusAmount = 0,
): number {
  const rawAmount = (effect.amountBps === undefined
    ? effect.amount ?? 0
    : Math.floor(currentValue * Math.max(0, effect.amountBps) / BASIS_POINTS)) + bonusAmount;
  return Math.min(
    effect.maximumAmount ?? Number.MAX_SAFE_INTEGER,
    Math.max(0, rawAmount),
  );
}

/** Xuanhu star burst of the current offline package: healing and revival effects +50%. */
const RECOVERY_STAR_BURST_HEALING_BPS = 5_000;
