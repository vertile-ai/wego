import { MHXY_STAR_TUNING } from "../mhxy-divine-star";
import { hasThirdStar } from "./mhxy-divine-star-effects";
import { hasStarMoonHpBypass, isStarMoonStatus, skillCurveScale, unitSkillLevel, wuliangGroupHealPower } from "../skill-level";
import { traitSpecialtySkillBonus, type SpecialtySkillBonus } from "../native-character-traits";
import { Battle } from "../battle";
import { statusIsDispellable, statusIsNegative } from "../status-classes";
import { SUMMON_SKILL, isGhostCreature, isHidden, nightDanceDamage, summonSkillTier, summonSkillValue } from "../summon-skills";
import { DARK_AURA_PVE_EFFECTS, getSect } from "../sects";
import { evaluateStarTalentMagic, hasMagicStarTalent } from "../star-talent-magic";
import { lingyueAbilityKey } from "../star-talent-lingyue";
import { evaluateStarTalentSupport, isYoumingDarkAuraAbilityId, isYoumingDeathTetherAbilityId, WULIANG_GROUP_HEALS } from "../star-talent-support";
import { PLAYABLE_TRANSFORMATION_CARDS, transformationStatModifiers } from "../transformation-cards";
import { BASIS_POINTS, multiHitCount, strikeScale, groupAttackCoefficientBps, fixedDamageMultiplier, fixedDamageSkillTerm, type CombatRulesConfig } from "../rules";
import { BattleUnit, SummonUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, AbilityId, BattleEvent, SpellElement, StatusInstance, UnitId } from "../types";
import { gainRage } from "./character-skills";
import { recordMedicineUse, reduceByMedicineDigestion } from "./consumables";
import { applyEnergyDisruption, applyManaDamage, applyPoisonDetonation, applySummonDefeatFollowUp } from "./damage-reactions";
import { applyDamage } from "./damage";
import { applyEquipmentStrikeFollowUps, applySetKaleidoscope, equipmentPassivesOf } from "./equipment";
import { applyCleanse, applyDrain, applyHeal, applyManaRestore, applyRevive } from "./healing";
import { rampageRetainsBeastForm } from "./sect-wanshou";
import { applyWumingReturnBuffTransfer } from "./sect-wuming";
import { ALCOHOL_ONLY_STATUS_IDS, type EventCollector, type RandomSource, TIANGONG_SUPPRESS_ABILITY_ID, actionSkillId, actionSkillLevel, clamp, consumeDouturnFirstAction, isQixingCurseSpellAbility, oppositeSide, readRoll, traitOf } from "./shared";
import { applySoulFormula } from "./soul-formula-effects";
import { skipsHpCost } from "./star-burst";
import { applyStarTalentMagicMpLossAfterHit, dragonRoarDamageBonusBps } from "./star-talent-magic";
import { hasNativeStarTalent } from "./star-talent-physical";
import { hasSealNativeStarTalent } from "./star-talent-seal";
import { hasSupportStarTalentSkill } from "./star-talent-support";
import { applyStatus, emitDefeatTransition, emitStatusRemovals, skillStatusAlreadyPresent } from "./status";
import { applyFrenzy, grantPurpleGourd, grantRockSoul, grantSignatureStatus, rollSummonChance, signatureDamageMultiplierBps } from "./summon-skill-effects";
import { summonMountainSpirit, summonSwordGuardian, summonSwordSpirit, summonUnderworldCompanions } from "./summoned-units";
import { canSelectEnemy, findExtraTarget } from "./targets";
import { applyZhenmoBossSkill } from "./tower";
import { applyStarBossSkill } from "./star-boss";
import { PlayerError } from "../../player-error";

/** The native text of Nulong Yin only confirms that repeat casts in the same round diminish; for now WEGO halves the skill term on each later cast (unconfirmed). */
const DRAGON_ROAR_REPEAT_SKILL_MULTIPLIER_BPS = 5_000;

export function containsStatusEffect(
  effect: AbilityEffect | undefined,
  statusId: Extract<StatusInstance, { statusId: string }>["statusId"],
): boolean {
  if (!effect) {
    return false;
  }
  return effect.kind === "status"
    ? effect.statusId === statusId
    : effect.kind === "sequence"
      ? effect.effects.some((nestedEffect) => containsStatusEffect(nestedEffect, statusId))
      : effect.kind === "soulFormula"
        ? (effect.formula === "wuming-gu-void-shadow" || effect.formula === "tianmo-li-shadow-flash") && statusId === "stealthed"
      : false;
}

export function consumeAbilityStatus(
  actor: BattleUnit,
  ability: AbilityDefinition,
  actionId: string,
  collector: EventCollector,
  round: number,
): void {
  if (hasStarMoonHpBypass(ability, actor.statuses)) {
    const removed = actor.removeStatuses(isStarMoonStatus);
    for (const status of removed) collector.emit({ type: "StatusRemoved", actionId, sourceId: actor.id,
      targetId: actor.id, statusId: status.statusId, sourceSkillId: status.sourceSkillId });
  }
  if (ability.consumesStatus === undefined || rampageRetainsBeastForm(actor, ability, round)) {
    return;
  }

  const removed = actor.removeStatuses((status) => status.statusId === ability.consumesStatus, 1);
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
}

const FOUR_SPIRITS_ELEMENTS: readonly SpellElement[] = ["water", "fire", "thunder", "earth"];

/** Random element order of Siling Jue; the elements come from the native text, base values are provisional WEGO settings. */
function fourSpiritsElement(
  battle: Battle,
  random: RandomSource,
  actionId: string,
  sourceId: UnitId,
  targetId: UnitId,
): SpellElement {
  const rollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId,
    targetId,
    checkId: "rage-four-spirits-element",
    damageKind: "magic",
  });
  const index = Math.min(
    FOUR_SPIRITS_ELEMENTS.length - 1,
    Math.floor(Math.max(0, Math.min(9_999, rollBps)) * FOUR_SPIRITS_ELEMENTS.length / BASIS_POINTS),
  );
  return FOUR_SPIRITS_ELEMENTS[index]!;
}

function latestDamageResultAmount(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  targetId: UnitId,
): number | undefined {
  for (let index = collector.events.length - 1; index >= 0; index -= 1) {
    const event = collector.events[index];
    if (event?.type === "DamageApplied"
      && event.actionId === actionId
      && event.sourceId === sourceId
      && event.targetId === targetId
      && event.damageKind === "magic") {
      return event.amount;
    }
  }
  return undefined;
}

/**
 * Character traits boost specialty divine skills cast by the character: the original skill effect is rewritten by the boosted
 * target, then handed to the existing resolution; extra bonuses such as star-sky still stack on top. A fractional part of a
 * round becomes one more round with proportional chance, rolled once per cast.
 */
function boostSpecialtySkillEffect(effect: AbilityEffect, bonus: SpecialtySkillBonus, roll: () => number): AbilityEffect {
  const { boost, multiplierBps } = bonus;
  const scale = (value: number) => value * multiplierBps / BASIS_POINTS;
  if (effect.kind === "drain") {
    return {
      ...effect,
      ...(effect.amountBps === undefined ? {} : { amountBps: effect.amountBps + bonus.drainBps }),
      ...(effect.maximumPerSourceLevel === undefined ? {} : { maximumPerSourceLevel: effect.maximumPerSourceLevel + bonus.drainCapPerLevel }),
    };
  }
  if (effect.kind === "manaRestore") {
    return {
      ...effect,
      ...(effect.maxMpBps === undefined ? {} : { maxMpBps: Math.floor(scale(effect.maxMpBps)) }),
      ...(effect.maximumPerTargetLevel === undefined ? {} : { maximumPerTargetLevel: scale(effect.maximumPerTargetLevel) }),
    };
  }
  if (effect.kind !== "status") return effect;
  if (bonus.persistent) effect = { ...effect, remainingRounds: SPECIALTY_PERSISTENT_ROUNDS };
  switch (boost) {
    case "amount":
      return {
        ...effect,
        ...(effect.amountBps === undefined ? {} : { amountBps: Math.floor(scale(effect.amountBps)) }),
        ...(effect.amountPerTargetLevel === undefined ? {} : { amountPerTargetLevel: scale(effect.amountPerTargetLevel) }),
      };
    case "rounds":
      return { ...effect, remainingRounds: scaleSpecialtyCount(effect.remainingRounds, multiplierBps, roll) };
    case "chance":
      return { ...effect, chanceBps: Math.min(BASIS_POINTS, Math.floor(scale(effect.chanceBps ?? 0))) };
    case "extraCost":
      return { ...effect, amountBps: BASIS_POINTS + Math.floor(scale((effect.amountBps ?? BASIS_POINTS) - BASIS_POINTS)) };
    default:
      return effect;
  }
}

/** Statuses lasting until battle end use the WEGO convention of 99 rounds. */
const SPECIALTY_PERSISTENT_ROUNDS = 99;

/** Multiplies a count or round count by the boost ratio: the integer part counts directly, the remainder adds one more with proportional chance. */
export function scaleSpecialtyCount(count: number, multiplierBps: number, roll: () => number): number {
  const scaled = count * multiplierBps;
  const whole = Math.floor(scaled / BASIS_POINTS);
  const remainderBps = scaled - whole * BASIS_POINTS;
  return whole + (remainderBps > 0 && roll() < remainderBps ? 1 : 0);
}

export function applyEffect(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  effect: AbilityEffect,
  targets: BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility?: AbilityDefinition,
  targetAbilityId?: AbilityId,
  transformationCardId?: string,
  requestedTargetCount = targets.length,
): void {
  targets = targets.filter((target) => !consumeDouturnFirstAction(
    battle,
    collector,
    actionId,
    sourceId,
    target,
  ));
  const spellElement = sourceAbility?.id === "rage_four_spirits"
    ? fourSpiritsElement(battle, random, actionId, sourceId, targets[0]?.id ?? sourceId)
    : sourceAbility?.element;
  const bypassMagicMitigation = sourceAbility?.id === "rage_four_spirits";
  const isDonghaiGroupSpell = sourceAbility?.sectId === "donghai_longgong"
    && sourceAbility.targetSide === "enemy"
    && sourceAbility.maximumTargets > 1
    && sourceAbility.tags.includes("spell");
  // The group attack coefficient uses the number of targets actually resolved; skills declared exempt from group rules resolve as single-target.
  // Extra targets rolled by Longgong group spells do not split damage: only targets within the skill's own cap count.
  const groupTargetCount = sourceAbility?.ignoresGroupAttackRule === true
    ? 1
    : isDonghaiGroupSpell
      ? Math.min(requestedTargetCount, sourceAbility.maximumTargets)
      : targets.length;
  const isMowangSectSpell = sourceAbility?.sectId === "mowang_shan"
    && sourceAbility.targetSide === "enemy"
    && sourceAbility.tags.includes("spell");
  if (sourceAbility?.id === "summon_volunteer" && effect.kind === "damage") {
    const actor = battle.getUnit(sourceId);
    const target = targets[0];
    if (!(actor instanceof SummonUnit) || !target) return;
    const repeat = actor.volunteerUsed;
    actor.volunteerUsed = true;
    for (let hitIndex = 0; hitIndex < (repeat ? 3 : 1) && actor.isActive() && target.isTargetable(); hitIndex++) {
      applyDamage(battle, collector, { actionId, sourceId, targetId: target.id, damageKind: "physical",
        abilityId: repeat ? sourceAbility.id : "basicAttack", basePower: 0, hitIndex, targetCount: 1, isPrimaryTarget: true }, random, rules);
    }
    applyEffect(battle, collector, actionId, sourceId, { kind: "selfDamage", basis: "maximum", hpBps: 1_000 },
      [actor], random, rules);
    if (repeat && actor.isActive()) {
      const rest = { statusId: "resting", sourceId, sourceSkillId: sourceAbility.id, remainingRounds: 2,
        activeFromRound: battle.round + 1 } as const;
      actor.applyStatusInstance(rest);
      collector.emit({ type: "StatusApplied", actionId, targetId: sourceId, ...rest });
    }
    return;
  }
  if (sourceAbility?.id === "summon_brave_charge") {
    // Yongmeng Chongfeng: each hit is a separate single-target physical attack; first 2 hits always land, then hits 3 and 4 are rolled in turn; a knockout guarantees all 4.
    const attacker = battle.getUnit(sourceId);
    const enemies = () => battle.unitsOn(oppositeSide(attacker.side)).filter(unit => canSelectEnemy(attacker, unit, sourceAbility));
    let current = targets[0]?.isTargetable() ? targets[0] : enemies()[0];
    let forceAll = false;
    for (let hitIndex = 0; hitIndex < 4 && current !== undefined; hitIndex += 1) {
      if (!battle.getUnit(sourceId).isActive()) break;
      if (hitIndex >= 2 && !forceAll) {
        const continues = rollSummonChance(battle, collector, random, actionId, sourceId, current.id, "summon.brave-charge-extra",
          hitIndex === 2 ? SUMMON_SKILL.braveChargeThirdHitChanceBps : SUMMON_SKILL.braveChargeFourthHitChanceBps);
        if (!continues) break;
      }
      const resolution = applyDamage(battle, collector, {
        actionId, sourceId, targetId: current.id, damageKind: "physical", basePower: effect.kind === "damage" ? effect.basePower : 0,
        abilityId: sourceAbility.id, hitIndex,
        damageMultiplierBps: hitIndex < 2 ? SUMMON_SKILL.braveChargeFirstHitsBps : SUMMON_SKILL.braveChargeLaterHitsBps,
      }, random, rules);
      if (resolution !== null && resolution.hpAfter <= 0) forceAll = true;
      const living = enemies();
      if (living.length === 0) break;
      const stay = living.includes(current) && rollSummonChance(battle, collector, random, actionId, sourceId, current.id,
        "summon.brave-charge-same-target", SUMMON_SKILL.braveChargeSameTargetChanceBps);
      if (!stay) {
        const others = living.filter(unit => unit.id !== current!.id);
        const pool = others.length > 0 ? others : living;
        const pick = readRoll(random, { round: battle.round, actionId, sourceId, targetId: current.id,
          checkId: "summon.brave-charge-target", damageKind: "physical", hitIndex });
        current = pool[Math.floor(pick * pool.length / BASIS_POINTS)] ?? pool[0];
      }
    }
    applyEquipmentStrikeFollowUps(
      battle, collector, actionId, sourceId, "physical", targets, sourceAbility, random, rules,
    );
    return;
  }
  const specialtySource = battle.findUnit(sourceId);
  const specialty = specialtySource === undefined ? undefined : traitSpecialtySkillBonus(traitOf(specialtySource), sourceAbility?.id);
  if (specialty !== undefined) {
    effect = boostSpecialtySkillEffect(effect, specialty, () => readRoll(random, {
      round: battle.round, actionId, sourceId, targetId: targets[0]?.id ?? sourceId, checkId: "trait.specialty-rounds",
    }));
  }
  switch (effect.kind) {
    case "sacrificeShield": {
      const source = battle.getUnit(sourceId);
      const target = targets.find(unit => unit.id !== sourceId && unit.side === source.side && unit.isActive());
      if (!target) return;
      // Moshou Chenggui costs 20% max HP; the shield is 15% of the caster's max HP and is halved at round end by the status lifecycle.
      const amount = Math.min(source.hp - 1, Math.floor(source.baseStats.maxHp * effect.hpBps / BASIS_POINTS));
      const change = source.setResource("hp", source.hp - amount);
      if (change.before > change.after) {
        collector.emit({ type: "DamageApplied", actionId, sourceId, targetId: sourceId,
          damageKind: "direct", damageOrigin: "passive", basePower: amount, amount: change.before - change.after, hpBefore: change.before,
          hpAfter: change.after, trigger: "self-sacrifice" });
        applyStatus(battle, collector, actionId, sourceId, target, { kind: "status", statusId: "shield",
          amount: Math.floor(source.baseStats.maxHp * 1_500 / BASIS_POINTS), remainingRounds: effect.remainingRounds }, random, rules, sourceAbility);
      }
      return;
    }
    case "zhenmoBossSkill":
      applyZhenmoBossSkill(battle, collector, actionId, sourceId, effect.skill, targets, random, rules, sourceAbility);
      return;
    case "starBossSkill":
      applyStarBossSkill(battle, collector, actionId, sourceId, effect, targets, random, rules, sourceAbility);
      return;
    case "escape": {
      const source = battle.getUnit(sourceId);
      const transition = source.forceExit();
      if (transition) emitDefeatTransition(source, transition, actionId, collector, actionId, sourceId);
      return;
    }
    case "damage": {
      const source = battle.getUnit(sourceId);
      const simultaneous = targets.length > 1 && sourceAbility?.damageDelivery !== "sequential";
      const magicComboTarget = targets.find(target => target.side !== source.side) ?? targets[0];
      const magicComboTriggered = sourceAbility !== undefined
        && effect.damageKind === "magic"
        && magicComboTarget !== undefined
        ? evaluateStarTalentMagic({
            actor: source.toState(),
            talentIds: source.toState().starTalentIds,
            pageId: source.toState().starTalentPageId,
            abilityId: sourceAbility.id,
            ability: sourceAbility,
            target: magicComboTarget.toState(),
            isPrimaryTarget: magicComboTarget === targets[0],
            isMonsterBattle: battle.mode === "pve",
            roundNumber: battle.round,
            roll: (checkId, probabilityBps) => {
              const rollBps = readRoll(random, {
                round: battle.round,
                actionId,
                sourceId,
                targetId: magicComboTarget.id,
                checkId: checkId as `star-talent.${string}`,
              });
              const success = rollBps < probabilityBps;
              collector.emit({
                type: "ChanceRolled",
                actionId,
                sourceId,
                targetId: magicComboTarget.id,
                checkId: checkId as `star-talent.${string}`,
                probabilityBps,
                rollBps,
                success,
              });
              return success;
            },
          }).damage.spellComboTriggered === true
        : false;
      const frenzyTarget = simultaneous ? targets.find(target => target.side !== source.side && target.isTargetable()) : undefined;
      const frenzyTriggered = frenzyTarget !== undefined
        && (effect.damageKind === "physical" || effect.damageKind === "magic")
        && applyFrenzy(battle, collector, actionId, source, frenzyTarget.id, false, random);
      const sourceStatsSnapshot = simultaneous ? source.effectiveStats() : undefined;
      const damageStart = collector.events.length;
      for (const target of targets) {
        if (!simultaneous && !source.isActive()) break;
        const eventCountBeforeSpellAbsorb = effect.onSpellAbsorb === undefined
          ? 0
          : collector.events.length;
        const hitStart = collector.events.length;
        if (sourceAbility?.id === "summon_cloud_piercing_crush"
          && !isGhostCreature(target) && !summonSkillTier(target, "faith-denial")
          && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.element-weakness",
            2_500 + (hasThirdStar(source) ? MHXY_STAR_TUNING.thirdStarWeaknessBonusBps : 0))) {
          grantSignatureStatus(collector, actionId, source.id, target, {
            statusId: "earthWeakness", sourceId: source.id, sourceSkillId: sourceAbility.id, remainingRounds: 2,
          });
        }
        const resolution = applyDamage(battle, collector, {
          actionId,
          sourceId,
          targetId: target.id,
          // Yewu Qingcheng deals fixed damage from own strength and speed and ignores attack and defense.
          damageKind: sourceAbility?.id === "summon_night_dance" ? "direct" : effect.damageKind,
          element: spellElement,
          basePower: sourceAbility?.id === "summon_night_dance" ? nightDanceDamage(source, target) : effect.basePower,
          sourceStatsSnapshot,
          frenzyHandledByGroup: simultaneous,
          // The strength conversion curve of these two moves is not public; it maps linearly from the current WEGO point ratio.
          attackPowerBonusBps: (effect.attackPowerBonusBps ?? 0) + (
            sourceAbility?.id === "summon_desperate_strike" && target.kind === "summon"
              && !collector.events.some(event => event.type === "ActionStarted" && event.actorId === target.id)
              ? Math.floor(2_000 * Math.min(1, (source.toState().attributePoints?.strength ?? 0) / Math.max(1, source.level * 5))) : 0
          ),

          damageMultiplierBps: signatureDamageMultiplierBps(battle, collector, random, actionId, source, target, sourceAbility?.id)
            ?? (sourceAbility?.id === "summon_mountain_shaker" && battle.mode === "pve"
            ? SUMMON_SKILL.mountainShakerPveDamageBps
            : sourceAbility?.id === "summon_frightening_sword" && target.kind === "summon" && source.mp > target.mp
            ? (effect.damageMultiplierBps ?? BASIS_POINTS) + Math.floor(4_000 * Math.min(1,
                (source.toState().attributePoints?.strength ?? 0) / Math.max(1, source.level * 5)))
            : ["sect_tiance_breakthrough_chasing_edge", "sect_tianmo_li_shadow_strike_silent_kill"].includes(sourceAbility?.id ?? "")
              && battle.mode === "pvp" && sourceAbility?.ignoresGroupAttackRule !== true ? 5_000 : effect.damageMultiplierBps),
          damageTags: effect.damageTags,
          defenseIgnoreBps: effect.defenseIgnoreBps,
          defenseIgnoreSummonBps: effect.defenseIgnoreSummonBps,
          criticalChanceBonusBps: effect.criticalChanceBonusBps,
          criticalChanceMultiplierBps: effect.criticalChanceMultiplierBps,
          hitRateBonusBps: effect.hitRateBonusBps,
          skillHitPerLevel: effect.skillHitPerLevel,
          alwaysHits: effect.alwaysHits,
          abilityId: sourceAbility?.id,
          nonCriticalFirstHitBonusBps: effect.nonCriticalFirstHitBonusBps,
          primaryTargetBonusBps: target === targets[0]
            ? (effect.primaryTargetBonusBps ?? 0)
              + (sourceAbility?.id === "summon_trample_ravage" && targets.length < 3 ? (3 - targets.length) * 2_500 : 0)
              + (sourceAbility?.id === "summon_spirit_water_flood" && hasThirdStar(source) ? MHXY_STAR_TUNING.thirdStarPrimaryBonusBps : 0)
            : 0,
          isPrimaryTarget: target === targets[0],
          targetCount: groupTargetCount,
          injuryBps: effect.injuryBps,
          isDonghaiGroupSpell,
          isMowangSectSpell,
          bypassMagicMitigation,
          sourceHealTarget: effect.sourceHealTarget,
          sourceHealBps: effect.sourceHealBps,
          sourceHealOnDefeatBps: effect.sourceHealOnDefeatBps,
          sourceHealInjuryBps: effect.sourceHealInjuryBps,
          sourceHealInjuryOnDefeatBps: effect.sourceHealInjuryOnDefeatBps,
          isTianmoShadowStrikeSkill: sourceAbility?.sectId === "tianmo_li"
            && sourceAbility.pathId === "shadow_strike",
          isQixingCurseSpell: isQixingCurseSpellAbility(sourceAbility),
        }, random, rules);
        if (resolution !== null) {
          applyStarTalentMagicMpLossAfterHit(
            battle,
            collector,
            actionId,
            source,
            target,
            sourceAbility,
            random,
            target === targets[0],
            rules,
            undefined,
            latestDamageResultAmount(collector, actionId, source.id, target.id),
          );
        }
        // "Triggers absorption" in Mantian Kuangsha means four-element absorption, not normal shield absorption.
        // The native text only poisons the chosen main target; secondary targets never enter this check even if element absorption happens.
        if (effect.onSpellAbsorb !== undefined && target === targets[0]) {
          const absorbed = collector.events.slice(eventCountBeforeSpellAbsorb).some((event) => (
            event.type === "DamageAbsorbed"
              && event.actionId === actionId
              && event.targetId === target.id
          ));
          if (absorbed && target.isActive()) {
            const trigger = effect.onSpellAbsorb;
            // Chihuo Blue I: when Mantian Kuangsha is absorbed, magic poison chance rises to 70%.
            const probabilityBps = sourceAbility?.id === "sect_mowang_shan_red_flame_flying_sand" && hasMagicStarTalent(source, 11905, 9492)
              ? 7_000 : clamp(trigger.chanceBps, 0, BASIS_POINTS);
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
            if (success) {
              applyStatus(
                battle,
                collector,
                actionId,
                sourceId,
                target,
                {
                  kind: "status",
                  statusId: trigger.statusId,
                  remainingRounds: trigger.remainingRounds,
                  amount: trigger.amount,
                  ...(sourceAbility?.id === "set_native_4109" ? { poisonKind: "magic" as const } : {}),
                },
                random,
                rules,
                sourceAbility,
              );
            }
          }
        }
        if (resolution !== null && sourceAbility?.id === "summon_frightening_sword") {
          applyManaDamage(collector, actionId, sourceId, target,
            Math.min(source.level * 5, Math.floor((resolution.hpBefore - resolution.hpAfter) * 0.5)));
        }
        if (resolution !== null && sourceAbility?.id === "sect_donghai_longgong_deep_current_tidal_ascension"
          && isHidden(target) && rollSummonChance(battle, collector, random, actionId, sourceId, target.id, "sect-status", 5_000)) {
          emitStatusRemovals(collector, actionId, sourceId, target.id, target.removeStatuses(status =>
            ["stealthed", "concealmentStealth"].includes(status.statusId)), "dispel");
        }
        const goldenIronNoHpCost = skipsHpCost(battle.getUnit(sourceId), battle.round) || battle.getUnit(sourceId).statuses.some(
          status => status.statusId === "goldenIron" && status.noHpCost,
        );
        if (effect.selfDamageBps !== undefined && resolution !== null && !goldenIronNoHpCost) {
          // In the current normal table, Sheshen Yibo self-damages 20% of actual damage, without the old 20% max HP cap.
          const source = battle.getUnit(sourceId);
          const dealt = resolution.hpBefore - resolution.hpAfter;
          const loss = Math.min(Math.floor(dealt * effect.selfDamageBps / BASIS_POINTS),
            effect.selfDamageMaxHpBps === undefined ? Infinity : Math.floor(source.effectiveStats().maxHp * effect.selfDamageMaxHpBps / BASIS_POINTS));
          if (loss > 0 && source.isActive()) {
            applyDamage(battle, collector, {
              actionId,
              sourceId,
              targetId: sourceId,
              damageKind: "direct",
              basePower: loss,
              trigger: "desperate-strike",
            }, random, rules);
          }
        }
        // Sheying Kuangxi: if this hit crits, or the Geshan Daniu it triggers crits, another hit follows.
        const chainCritical = (critical: boolean | undefined, from: number) => critical === true || effect.chainCriticalFollowUp === true
          && collector.events.slice(from).some(event => event.type === "DamageApplied" && event.sourceId === sourceId
            && event.trigger === "distant-strike" && event.critical === true);
        if (chainCritical(resolution?.critical, hitStart) && effect.criticalFollowUp && target.isActive()) {
          const followUp = effect.criticalFollowUp;
          const maxHits = Math.max(0, Math.min(2, Math.floor(followUp.maxHits)));
          for (let hitIndex = 1; hitIndex <= maxHits; hitIndex += 1) {
            if (!target.isActive()) {
              break;
            }
            const followUpStart = collector.events.length;
            const followUpResolution = applyDamage(battle, collector, {
              actionId,
              sourceId,
              targetId: target.id,
              damageKind: followUp.damageKind,
              element: spellElement,
              basePower: followUp.basePower,
              damageTags: followUp.damageTags,
              defenseIgnoreBps: followUp.defenseIgnoreBps,
              defenseIgnoreSummonBps: followUp.defenseIgnoreSummonBps,
              ...(effect.chainCriticalFollowUp
                ? { criticalChanceMultiplierBps: effect.criticalChanceMultiplierBps,
                    nonCriticalFirstHitBonusBps: effect.nonCriticalFirstHitBonusBps, abilityId: sourceAbility?.id }
                : {}),
              hitIndex,
              targetCount: 1,
              isDonghaiGroupSpell,
              isMowangSectSpell,
            }, random, rules);
            // Sheying Kuangxi: the extra attack (or the Geshan Daniu it triggers) must also crit for one more to follow.
            if (effect.chainCriticalFollowUp && !chainCritical(followUpResolution?.critical, followUpStart)) {
              break;
            }
          }
        }
        if (
          resolution?.transition
          && (resolution.transition.type === "ghost" || resolution.transition.type === "exited")
          && target.kind === "summon"
          && effect.followUpOnDefeat
        ) {
          applySummonDefeatFollowUp(
            battle,
            collector,
            actionId,
            sourceId,
            target,
            effect.followUpOnDefeat,
            random,
            rules,
          );
        }
        if (
          resolution?.transition
          && (resolution.transition.type === "downed"
            || resolution.transition.type === "ghost"
            || resolution.transition.type === "exited")
          && effect.onDefeat !== undefined
        ) {
          const source = battle.getUnit(sourceId);
          if (source.isActive()) {
            applyStatus(
              battle,
              collector,
              actionId,
              sourceId,
              source,
              {
                kind: "status",
                ...effect.onDefeat,
              },
              random,
              rules,
              sourceAbility,
            );
          }
        }
        if (resolution !== null && effect.extraTarget !== undefined && targets.length === 1) {
          const source = battle.getUnit(sourceId);
          const extraTarget = findExtraTarget(battle, source, target, sourceAbility);
          if (extraTarget) {
            const probabilityBps = clamp(
              target.isActive()
                ? effect.extraTarget.chanceBps
                : effect.extraTarget.defeatedTargetChanceBps,
              0,
              BASIS_POINTS,
            );
            const rollBps = readRoll(random, {
              round: battle.round,
              actionId,
              sourceId,
              targetId: target.id,
              checkId: "sect-extra-target",
            });
            const success = rollBps < probabilityBps;
            collector.emit({
              type: "ChanceRolled",
              actionId,
              sourceId,
              targetId: target.id,
              checkId: "sect-extra-target",
              probabilityBps,
              rollBps,
              success,
            });
            if (success) {
              applyDamage(battle, collector, {
                actionId,
                sourceId,
                targetId: extraTarget.id,
                damageKind: effect.damageKind,
                element: spellElement,
                basePower: effect.basePower,
                attackPowerBonusBps: effect.attackPowerBonusBps,
                damageMultiplierBps: effect.damageMultiplierBps,
                damageTags: effect.damageTags,
                defenseIgnoreBps: effect.defenseIgnoreBps,
                defenseIgnoreSummonBps: effect.defenseIgnoreSummonBps,
                criticalChanceBonusBps: effect.criticalChanceBonusBps,
                criticalChanceMultiplierBps: effect.criticalChanceMultiplierBps,
                nonCriticalFirstHitBonusBps: effect.nonCriticalFirstHitBonusBps,
                targetCount: 1,
                isDonghaiGroupSpell,
                isMowangSectSpell,
                sourceHealTarget: effect.sourceHealTarget,
                sourceHealBps: effect.sourceHealBps,
                sourceHealOnDefeatBps: effect.sourceHealOnDefeatBps,
                sourceHealInjuryBps: effect.sourceHealInjuryBps,
                sourceHealInjuryOnDefeatBps: effect.sourceHealInjuryOnDefeatBps,
                isTianmoShadowStrikeSkill: sourceAbility?.sectId === "tianmo_li"
                  && sourceAbility.pathId === "shadow_strike",
                isQixingCurseSpell: isQixingCurseSpellAbility(sourceAbility),
                hitIndex: 1,
              }, random, rules);
            }
          }
        }
      }
      if (simultaneous && !frenzyTriggered) {
        const hits = collector.events.slice(damageStart).filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
          event.type === "DamageApplied" && event.actionId === actionId && event.sourceId === sourceId
          && (event.damageKind === "physical" || event.damageKind === "magic")
          && battle.findUnit(event.targetId)?.side !== source.side
        ));
        const defeated = hits.find(hit => hit.hpAfter === 0);
        if (defeated) applyFrenzy(battle, collector, actionId, source, defeated.targetId, true, random);
      }
      // The sect star-sky spell combo is rolled only once at the start of a skill action; extra hits carry
      // the magic-combo marker, so applyDamage does not enter this star-sky combo check again.
      if (magicComboTriggered) {
        for (const target of targets) {
          if (!source.isActive() || !target.isTargetable()) continue;
          applyDamage(battle, collector, {
            actionId,
            sourceId,
            targetId: target.id,
            damageKind: effect.damageKind,
            element: spellElement,
            basePower: effect.basePower,
            sourceStatsSnapshot,
            attackPowerBonusBps: effect.attackPowerBonusBps,
            damageMultiplierBps: effect.damageMultiplierBps,
            damageTags: effect.damageTags,
            defenseIgnoreBps: effect.defenseIgnoreBps,
            defenseIgnoreSummonBps: effect.defenseIgnoreSummonBps,
            criticalChanceBonusBps: effect.criticalChanceBonusBps,
            criticalChanceMultiplierBps: effect.criticalChanceMultiplierBps,
            nonCriticalFirstHitBonusBps: effect.nonCriticalFirstHitBonusBps,
            primaryTargetBonusBps: target === targets[0] ? effect.primaryTargetBonusBps : 0,
            isPrimaryTarget: target === targets[0],
            targetCount: groupTargetCount,
            isDonghaiGroupSpell,
            isMowangSectSpell,
            bypassMagicMitigation,
            sourceHealTarget: effect.sourceHealTarget,
            sourceHealBps: effect.sourceHealBps,
            sourceHealOnDefeatBps: effect.sourceHealOnDefeatBps,
            sourceHealInjuryBps: effect.sourceHealInjuryBps,
            sourceHealInjuryOnDefeatBps: effect.sourceHealInjuryOnDefeatBps,
            isTianmoShadowStrikeSkill: sourceAbility?.sectId === "tianmo_li"
              && sourceAbility.pathId === "shadow_strike",
            isQixingCurseSpell: isQixingCurseSpellAbility(sourceAbility),
            trigger: "magic-combo",
            hitIndex: 1,
          }, random, rules);
        }
      }
      if (sourceAbility?.id === "summon_stone_shatter" && source.isActive()) grantRockSoul(collector, actionId, source);
      if (sourceAbility?.id === "summon_sword_mountains" && battle.mode === "pvp" && source.isActive()) {
        grantPurpleGourd(collector, actionId, source);
      }
      if (sourceAbility?.id === "summon_holy_sword" && source.isActive()) {
        const dealt = collector.events.slice(damageStart).reduce((sum, event) => event.type === "DamageApplied"
          && event.actionId === actionId && event.sourceId === sourceId && event.targetId !== sourceId
          ? sum + event.amount : sum, 0);
        if (dealt > 0) {
          applyStatus(battle, collector, actionId, sourceId, source, {
            kind: "status", statusId: "shield", amount: Math.floor(dealt * SUMMON_SKILL.holySwordShieldBps / BASIS_POINTS),
            remainingRounds: SUMMON_SKILL.holySwordShieldRounds,
          }, random, rules, sourceAbility);
        }
      }
      if (sourceAbility?.id === "summon_dragon_spear" && source.isActive()) {
        const dealt = collector.events.slice(damageStart).reduce((sum, event) => event.type === "DamageApplied"
          && event.actionId === actionId && event.sourceId === sourceId && event.targetId !== sourceId
          ? sum + event.amount : sum, 0);
        applyStatus(battle, collector, actionId, sourceId, source, {
          kind: "status", statusId: "shield", amount: Math.min(source.level * 25, Math.floor(dealt * 0.25)), remainingRounds: 1,
        }, random, rules, sourceAbility);
      }
      // Xiaofeng Poshi: after a knockout, roll once for an extra attack, with doubled chance on a character knockout; it hits a random living enemy, also with the target-based attack bonus.
      if (sourceAbility?.id === "summon_roaring_wind_break" && source.isActive()) {
        const knockedOut = collector.events.slice(damageStart).filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
          event.type === "DamageApplied" && event.actionId === actionId && event.sourceId === sourceId
          && event.hpAfter === 0 && battle.findUnit(event.targetId)?.side !== source.side
        ));
        const living = battle.unitsOn(oppositeSide(source.side)).filter(unit => canSelectEnemy(source, unit, sourceAbility));
        if (knockedOut.length > 0 && living.length > 0 && rollSummonChance(
          battle, collector, random, actionId, sourceId, knockedOut[0].targetId, "summon.roaring-wind-follow-up",
          knockedOut.some(event => battle.findUnit(event.targetId)?.kind === "hero")
            ? SUMMON_SKILL.roaringWindFollowUpChanceBps * 2 : SUMMON_SKILL.roaringWindFollowUpChanceBps,
        )) {
          const pick = readRoll(random, { round: battle.round, actionId, sourceId, targetId: sourceId,
            checkId: "summon.roaring-wind-target", damageKind: "physical", hitIndex: 1 });
          const target = living[Math.min(living.length - 1, Math.floor(pick * living.length / BASIS_POINTS))];
          applyDamage(battle, collector, {
            actionId, sourceId, targetId: target.id, damageKind: "physical", basePower: effect.basePower,
            attackPowerBonusBps: effect.attackPowerBonusBps, abilityId: sourceAbility.id, hitIndex: 1,
          }, random, rules);
        }
      }
      applyEquipmentStrikeFollowUps(
        battle, collector, actionId, sourceId, effect.damageKind, targets, sourceAbility, random, rules,
      );
      return;
    }
    case "multiDamage": {
      const skillLevel = actionSkillLevel(battle.getUnit(sourceId), sourceAbility);
      // Liuxing Feishi by summon level: 2 hits below level 30, 3 hits from level 30.
      const hitCount = sourceAbility?.id === "summon_meteor_arrows" && battle.getUnit(sourceId).level < 30 ? 2
        : multiHitCount(effect, skillLevel);
      const beastRounds = battle.mode === "pvp" && effect.strikeProfile === "frenzy"
        ? battle.getUnit(sourceId).statuses.find(status => status.statusId === "beastForm")?.remainingRounds : 0;
      // Distributed multi-hit: all hits fall in turn by target order; when a fallen target's turn comes, it passes to the next attackable target.
      const hitPlan: (readonly [BattleUnit, number])[][] = effect.distributeHits === true
        ? [Array.from({ length: hitCount }, (_, hitIndex) => [targets[hitIndex % targets.length]!, hitIndex] as const)]
        : targets.map((target) => Array.from({ length: hitCount }, (_, hitIndex) => [target, hitIndex] as const));
      for (const hits of hitPlan) {
        for (const [plannedTarget, hitIndex] of hits) {
          if (!battle.getUnit(sourceId).isActive()) break;
          const plannedPosition = targets.indexOf(plannedTarget);
          const target = effect.distributeHits === true
            ? targets.map((_, offset) => targets[(plannedPosition + offset) % targets.length]!)
              .find(candidate => canSelectEnemy(battle.getUnit(sourceId), candidate, sourceAbility))
            : plannedTarget;
          if (target === undefined || !target.isTargetable()) break;
          if (sourceAbility?.id === "sect_tiance_breakthrough_relentless_strike") {
            // The native text only confirms that HP cost grows with attack count; the 1% per-attack cap is a WEGO setting.
            applyEffect(battle, collector, actionId, sourceId,
              { kind: "selfDamage", hpBps: 100, basis: "maximum" }, [], random, rules, sourceAbility);
            if (!battle.getUnit(sourceId).isActive()) break;
          }
          if (effect.hitChanceBps !== undefined) {
            const probabilityBps = clamp(
              effect.hitChanceBps - hitIndex * (effect.hitChanceDecayBps ?? 0),
              0,
              BASIS_POINTS,
            );
            const rollBps = readRoll(random, {
              round: battle.round,
              actionId,
              sourceId,
              targetId: target.id,
              checkId: "sect-multi-hit",
              damageKind: effect.damageKind,
              hitIndex,
            });
            const success = rollBps < probabilityBps;
            collector.emit({
              type: "ChanceRolled",
              actionId,
              sourceId,
              targetId: target.id,
              checkId: "sect-multi-hit",
              probabilityBps,
              rollBps,
              success,
              hitIndex,
            });
            if (!success) {
              break;
            }
          }
          const isDoubleStar = sourceAbility?.id === "summon_double_star_flash"
            || sourceAbility?.id === "summon_qingshuang_sword_dance";
          const hitMultiplierBps = hitIndex === 0 && !isDoubleStar
            ? BASIS_POINTS
            : effect.hitMultiplierBps ?? BASIS_POINTS;
          const damageEventStart = collector.events.length;
          const damageResolution = applyDamage(battle, collector, {
            actionId,
            sourceId,
            targetId: target.id,
            damageKind: effect.damageKind,
            element: spellElement,
            strike: strikeScale(effect, hitIndex, beastRounds),
            basePower: isDoubleStar || effect.strikeProfile ? effect.basePower : Math.max(
              1,
              Math.floor(effect.basePower * hitMultiplierBps / BASIS_POINTS),
            ),
            abilityId: sourceAbility?.id,
            skillHitPerLevel: effect.skillHitPerLevel,
            damageMultiplierBps: isDoubleStar ? hitMultiplierBps : effect.damageMultiplierBps,
            damageTags: effect.damageTags,
            defenseIgnoreBps: effect.defenseIgnoreBps,
            targetCount: groupTargetCount,
            isDonghaiGroupSpell,
            isMowangSectSpell,
            isTianmoShadowStrikeSkill: sourceAbility?.sectId === "tianmo_li"
              && sourceAbility.pathId === "shadow_strike",
            isQixingCurseSpell: isQixingCurseSpellAbility(sourceAbility),
            hitIndex,
            injuryBps: effect.injuryBps,
            alwaysHits: effect.alwaysHits,
          }, random, rules);
          // Blowdart magic poison is rolled per hit: only when this hit actually removes HP
          // does it take 30%, and it only keeps stacking magic poison damage left by the same caster.
          if (sourceAbility?.id === "sect_tianmo_li_swift_seal_dark_cut"
            && damageResolution !== null
            && damageResolution.hpBefore > damageResolution.hpAfter) {
            let damageEvent: Extract<BattleEvent, { type: "DamageApplied" }> | undefined;
            for (let eventIndex = collector.events.length - 1; eventIndex >= damageEventStart; eventIndex -= 1) {
              const event = collector.events[eventIndex];
              if (event?.type === "DamageApplied"
                && event.actionId === actionId
                && event.sourceId === sourceId
                && event.hitIndex === hitIndex
                && event.damageKind === effect.damageKind) {
                damageEvent = event;
                break;
              }
            }
            const poisonTarget = damageEvent === undefined ? target : battle.getUnit(damageEvent.targetId);
            const rollBps = readRoll(random, {
              round: battle.round,
              actionId,
              sourceId,
              targetId: poisonTarget.id,
              checkId: "sect-status",
              damageKind: "physical",
              hitIndex,
            });
            const success = rollBps < 3_000;
            collector.emit({
              type: "ChanceRolled",
              actionId,
              sourceId,
              targetId: poisonTarget.id,
              checkId: "sect-status",
              probabilityBps: 3_000,
              rollBps,
              success,
              hitIndex,
            });
            if (success) {
              const existingMagicPoison = poisonTarget.statuses.find(
                (status): status is Extract<StatusInstance, { statusId: "poison" }> => (
                  status.statusId === "poison"
                  && status.poisonKind === "magic"
                  && status.sourceId === sourceId
                ),
              );
              applyStatus(
                battle,
                collector,
                actionId,
                sourceId,
                poisonTarget,
                {
                  kind: "status",
                  statusId: "poison",
                  remainingRounds: 3,
                  amount: (existingMagicPoison?.damage ?? 0) + 200,
                  poisonKind: "magic",
                },
                random,
                rules,
                sourceAbility,
              );
            }
          }
        }
      }
      // A multi-hit single-target skill is still one full attack action; equipment splash/combo is consumed once after all hits resolve.
      applyEquipmentStrikeFollowUps(
        battle, collector, actionId, sourceId, effect.damageKind, targets, sourceAbility, random, rules,
      );
      return;
    }
    case "twoStageDamage":
      for (const target of targets) {
        applyTwoStageDamage(
          battle,
          collector,
          actionId,
          sourceId,
          target,
          effect,
          random,
          rules,
          isDonghaiGroupSpell,
          isMowangSectSpell,
          spellElement,
          sourceAbility,
        );
      }
      return;
    case "heal": {
      const wuliangGroup = sourceAbility !== undefined && WULIANG_GROUP_HEALS.has(sourceAbility.id);
      // Abnormal hexagram: only boosts healing from sect skills (including Yuhun formulas); special and divine skills are unaffected.
      const guaHealBoostBps = sourceAbility?.sectId !== undefined && (sourceAbility.rageCost ?? 0) === 0 && sourceAbility.divineSkill !== true
        ? equipmentPassivesOf(battle.getUnit(sourceId)).guaHealBoostBps ?? 0
        : 0;
      for (const target of effect.applyTo === "source" ? [battle.getUnit(sourceId)] : targets) {
        const sourceState = battle.getUnit(sourceId).toState();
        const lifeBreathHealingBonusBps = sourceState.sectId === "zhenyuan_wuzhuang"
          && sourceState.pathId === "heavenly_seal"
          && sourceAbility?.sectId === "zhenyuan_wuzhuang"
          && sourceAbility.pathId === "heavenly_seal"
          && target.hasStatus("lifeBreath")
          ? getSect("zhenyuan_wuzhuang")?.combatProfile?.lifeBreathHealingBonusBps ?? 0
          : 0;
        // Wuliang group HP uses a separate curve. Set copies retain their fixed base.
        const curvedSectHeal = sourceAbility?.sectId !== undefined && (sourceAbility.rageCost ?? 0) === 0
          && sourceAbility.divineSkill !== true;
        const healSkillLevel = actionSkillLevel(battle.getUnit(sourceId), sourceAbility);
        const curvedAmount = wuliangGroup ? wuliangGroupHealPower(effect.amount, healSkillLevel)
          : curvedSectHeal ? skillCurveScale(effect.amount, healSkillLevel) : effect.amount;
        const curvedInjury = curvedSectHeal ? skillCurveScale(effect.injuryAmount ?? 0, healSkillLevel) : effect.injuryAmount ?? 0;
        const baseAmount = Math.min(
          curvedAmount + Math.floor(target.baseStats.maxHp * (effect.maxHpBps ?? 0) / BASIS_POINTS),
          effect.maximumPerTargetLevel === undefined ? Infinity : target.level * effect.maximumPerTargetLevel,
        );
        // Wulin Chunxiao heals the first target more; the native text gives no amount, WEGO sets 20%.
        const lingyuePrimaryHealBps = sourceAbility?.sectId === "lingyue"
          && lingyueAbilityKey(sourceAbility.id) === "spring" && target.id === targets[0]?.id ? 2_000 : 0;
        const healing = applyHeal(
          battle,
          collector,
          actionId,
          sourceId,
          target,
          sourceAbility?.divineSkill === true ? reduceByMedicineDigestion(target, baseAmount)
            : Math.floor(baseAmount * (target.id === sourceId ? effect.selfMultiplierBps ?? BASIS_POINTS : BASIS_POINTS) / BASIS_POINTS),
          rules,
          (effect.healingPowerBps ?? 0) + lifeBreathHealingBonusBps + guaHealBoostBps + lingyuePrimaryHealBps,
          random,
          Math.floor(curvedInjury * (BASIS_POINTS + lingyuePrimaryHealBps) / BASIS_POINTS
            * (target.id === sourceId ? effect.selfMultiplierBps ?? BASIS_POINTS : BASIS_POINTS) / BASIS_POINTS),
          undefined,
          {
            activeSkillHeal: true,
            ...(wuliangGroup || sourceAbility?.id === "set_native_4104" ? { wuliangTargetCount: targets.length } : {}),
            ...(effect.maximumPerTargetLevel === undefined ? {} : {
              maximumRecoveryAmount: target.level * effect.maximumPerTargetLevel,
            }),
          },
        );
        if (sourceAbility?.id === "rage_group_rainfall" && healing.restoredAmount > 0) {
          recordMedicineUse(battle, collector, actionId, sourceId, target);
        }
        if (effect.overflowShieldBps !== undefined && healing.overflowAmount > 0) {
          const shieldAmount = Math.floor(
            healing.overflowAmount * clamp(effect.overflowShieldBps, 0, BASIS_POINTS) / BASIS_POINTS,
          );
          if (shieldAmount > 0) {
            applyStatus(battle, collector, actionId, sourceId, target, {
              kind: "status",
              statusId: "shield",
              remainingRounds: 1,
              amount: shieldAmount,
            }, random, rules, sourceAbility);
          }
        }
      }
      return;
    }
    case "rageRestore":
      for (const target of targets) {
        gainRage(collector, target, sourceId, effect.amount, actionId);
      }
      return;
    case "manaRestore":
      for (const target of effect.applyTo === "source" ? [battle.getUnit(sourceId)] : targets) {
        applyManaRestore(battle, collector, actionId, sourceId, target, effect, sourceAbility);
      }
      return;
    case "cleanse":
      // wuming wind_guard Orange II only raises the dispel chance for Guiyuan's "remaining statuses"; the fixed first
      // positive/negative dispel is still done by the skill's original effect, and the bonus does not spread to other cleansing skills.
      if (sourceAbility !== undefined
        && (sourceAbility.id === "sect_wuming_gu_wind_guard_soul_rush"
          || sourceAbility.id === "sect_wuming_gu_soul_harvest_soul_rush")
        && effect.mode === "positive"
        && hasNativeStarTalent(battle.getUnit(sourceId), 9768)) {
        // The Guiyuan node merges the original skill's three removal steps into "all buffs/debuffs"; the later two steps
        // still come here, but with no targets left, so they produce no further removal or transfer.
        const cleanseTargets = effect.applyTo === "source"
          ? [battle.getUnit(sourceId)]
          : targets;
        for (const cleanseTarget of cleanseTargets) {
          applyWumingReturnBuffTransfer(
            battle,
            collector,
            actionId,
            sourceId,
            cleanseTarget,
            random,
          );
        }
        return;
      }
      const wumingCleanseChanceBps = sourceAbility !== undefined
        && (sourceAbility.id === "sect_wuming_gu_wind_guard_soul_rush"
          || sourceAbility.id === "sect_wuming_gu_soul_harvest_soul_rush")
        && effect.mode === "all"
        && effect.chanceBps !== undefined
        && hasNativeStarTalent(battle.getUnit(sourceId), 9755)
        ? Math.min(BASIS_POINTS, effect.chanceBps + 2_000)
        : effect.chanceBps;
      if (effect.applyTo === "source") {
        applyCleanse(
          battle,
          collector,
          actionId,
          sourceId,
          battle.getUnit(sourceId),
          effect.mode,
          effect.maximumStatuses,
          wumingCleanseChanceBps,
          effect.excludeStatusIds,
          random,
          effect.randomSingle,
          effect.includeAlcohol,
        );
        return;
      }
      for (const target of targets) {
        const cleanseSource = battle.getUnit(sourceId);
        const difuDispelsAll = (isYoumingDeathTetherAbilityId(sourceAbility?.id)
          && effect.mode === "positive"
          && ((hasSupportStarTalentSkill(cleanseSource, 9549) && target.statuses.some(status => status.statusId === "taunted"
            || status.statusId === "poison" && status.poisonKind === "gu"))
            || (hasSupportStarTalentSkill(cleanseSource, 9520) && cleanseSource.hasStatus("deathTether"))
            || hasSupportStarTalentSkill(cleanseSource, 9540) && battle.units.some(unit => unit.isActive()
              && unit.id.startsWith(`${sourceId}-underworld-companion-horse-face-`))))
        applyCleanse(
          battle,
          collector,
          actionId,
          sourceId,
          target,
          effect.mode,
          difuDispelsAll ? undefined : effect.maximumStatuses,
          difuDispelsAll ? undefined : wumingCleanseChanceBps,
          effect.excludeStatusIds,
          random,
          effect.randomSingle,
          effect.includeAlcohol,
        );
      }
      return;
    case "phoenixReturn": {
      const source = battle.getUnit(sourceId);
      for (const target of targets) {
        applyRevive(battle, collector, actionId, sourceId, target, {
          kind: "revive", hpPercentBps: BASIS_POINTS, injuryAmount: target.injury,
        }, random, rules);
      }
      const hpBefore = source.hp;
      const injuryBefore = source.injury;
      source.setResource("hp", 1);
      source.addInjury(Math.max(0, source.baseStats.maxHp - 1 - source.injury));
      if (hpBefore > source.hp) collector.emit({ type: "DamageApplied", actionId, sourceId, targetId: sourceId,
        damageKind: "direct", damageOrigin: "passive", basePower: hpBefore - source.hp, amount: hpBefore - source.hp,
        hpBefore, hpAfter: source.hp, trigger: "self-sacrifice", injuryBefore, injuryAfter: source.injury });
      applyManaDamage(collector, actionId, sourceId, source, source.mp);
      battle.phoenixReturnUses[source.id] = (battle.phoenixReturnUses[source.id] ?? 0) + 1;
      return;
    }
    case "revive":
      for (const target of targets) {
        applyRevive(battle, collector, actionId, sourceId, target, effect, random, rules);
      }
      return;
    case "sunMoonHarmony": {
      const source = battle.getUnit(sourceId);
      for (const target of targets) {
        if (target.side === source.side) {
          applyStatus(
            battle,
            collector,
            actionId,
            sourceId,
            target,
            { kind: "status", statusId: "magicImmune", remainingRounds: effect.magicImmuneRounds, enemyOnly: true },
            random,
            rules,
            sourceAbility,
          );
          applyStatus(
            battle,
            collector,
            actionId,
            sourceId,
            target,
            {
              kind: "status",
              statusId: "defenseDown",
              remainingRounds: effect.allyDefenseDownRounds,
              amountBps: effect.allyDefenseDownAmount * 100,
              defenseScope: "physical",
            },
            random,
            rules,
            sourceAbility,
          );
          continue;
        }

        applyDamage(
          battle,
          collector,
          {
            actionId,
            sourceId,
            targetId: target.id,
            damageKind: "physical",
            basePower: effect.enemyBasePower,
          },
          random,
          rules,
        );
        applyStatus(
          battle,
          collector,
          actionId,
          sourceId,
          source,
          { kind: "status", statusId: "magicImmune", remainingRounds: effect.magicImmuneRounds, enemyOnly: true },
          random,
          rules,
          sourceAbility,
        );
        applyStatus(battle, collector, actionId, sourceId, source, {
          kind: "status", statusId: "defenseDown", remainingRounds: effect.allyDefenseDownRounds,
          amountBps: effect.allyDefenseDownAmount * 100, defenseScope: "physical",
        }, random, rules, sourceAbility);
      }
      return;
    }
    case "drain": {
      // Yingfu Orange I: Mianli Cangzhen drains 20 extra rage.
      const source = battle.getUnit(sourceId);
      const drain = sourceAbility?.id === "rage_rage_needle" && effect.amount !== undefined
        && (hasSealNativeStarTalent(source, 8855) || hasSealNativeStarTalent(source, 8868))
        ? { ...effect, amount: effect.amount + 20 } : effect;
      for (const target of targets) {
        applyDrain(battle, collector, actionId, sourceId, target, drain, random, rules, sourceAbility);
      }
      return;
    }
    case "fixedDamage": {
      const source = battle.getUnit(sourceId);
      const isDragonRoar = ["soul_donghai_longgong_dragon-roar", "sect_donghai_longgong_deep_current_dragon_howl"].includes(sourceAbility?.id ?? "");
      // The skill term grows with level and decays with target count; fixed-damage attributes do not decay and apply in full to every target.
      let skillAmount = Math.floor(
        fixedDamageSkillTerm(effect, source.level, rules, source.skillLevel === undefined ? undefined : unitSkillLevel(source, sourceAbility?.id))
          * groupAttackCoefficientBps(groupTargetCount, rules) / BASIS_POINTS,
      );
      if (isDragonRoar) {
        // ActionStarted is already in the collector before this effect; diminish by actual actions of the same side this round, so other rounds and enemy casts do not interfere.
        const sameRoundUseCount = collector.events.filter((event) => (
          event.type === "ActionStarted"
          && event.abilityId === sourceAbility?.id
          && battle.findUnit(event.actorId)?.side === source.side
        )).length;
        for (let repeatIndex = 1; repeatIndex < sameRoundUseCount; repeatIndex += 1) {
          skillAmount = Math.floor(skillAmount * DRAGON_ROAR_REPEAT_SKILL_MULTIPLIER_BPS / BASIS_POINTS);
        }
      }
      const amount = skillAmount + (source.effectiveStats().fixedDamage ?? 0);
      const dragonRoarBonusBps = isDragonRoar ? dragonRoarDamageBonusBps(battle, source, sourceAbility) : 0;
      const hiddenWeaponPenalty = sourceAbility?.tags.includes("hidden-weapon") ? 0.5 : 1;
      for (const target of targets) {
        const resolvedAmount = Math.floor(amount * fixedDamageMultiplier(battle, source.side, target.side) * hiddenWeaponPenalty);
        if (isDragonRoar) {
          // Record MP damage first so a low-HP target still takes both resource damages.
          applyManaDamage(collector, actionId, sourceId, target, resolvedAmount);
          applyStarTalentMagicMpLossAfterHit(
            battle,
            collector,
            actionId,
            source,
            target,
            sourceAbility,
            random,
            target === targets[0],
            rules,
            resolvedAmount,
          );
          applyDamage(battle, collector, {
            actionId,
            sourceId,
            targetId: target.id,
            damageKind: "direct",
            basePower: Math.floor(resolvedAmount * (BASIS_POINTS + dragonRoarBonusBps) / BASIS_POINTS),
            element: sourceAbility?.element,
            targetCount: groupTargetCount,
            abilityId: sourceAbility?.id,
          }, random, rules);
          continue;
        }
        if (effect.resource === "mp") {
          applyManaDamage(collector, actionId, sourceId, target, resolvedAmount);
          continue;
        }
        applyDamage(battle, collector, {
          actionId,
          sourceId,
          targetId: target.id,
          damageKind: "direct",
          basePower: resolvedAmount,
          element: sourceAbility?.element,
          targetCount: groupTargetCount,
          abilityId: sourceAbility?.id,
          injuryBps: rollSkillInjury(battle, collector, random, actionId, sourceId, target.id, effect),
        }, random, rules);
      }
      return;
    }
    case "poisonDetonate":
      for (const target of targets) {
        applyPoisonDetonation(battle, collector, actionId, sourceId, target, random, rules, effect);
      }
      return;
    case "swapCombatSlices":
      for (const target of targets) {
        if (effect.excludesSystem && (target.kind === "system" || target.kind === "hero" && !target.isPlayerCharacter())) continue;
        const success = effect.chanceBps === undefined || rollSummonChance(battle, collector, random, actionId,
          sourceId, target.id, "sect-status", effect.chanceBps);
        if (success) applySwapCombatSlices(battle, collector, actionId, sourceId, target, effect.fields, effect.swapStatuses);
        if (effect.restsNextRound) {
          const source = battle.getUnit(sourceId);
          source.applyStatusInstance({ statusId: "resting", sourceId, remainingRounds: 2 });
          collector.emit({ type: "StatusApplied", actionId, sourceId, targetId: sourceId, statusId: "resting", remainingRounds: 2 });
        }
      }
      return;
    case "selfDamage": {
      const self = battle.findUnit(sourceId);
      if (self === undefined || !self.isActive()) {
        return;
      }
      if (skipsHpCost(self, battle.round)) {
        return;
      }
      const costBasis = effect.basis === "maximum" ? self.baseStats.maxHp : self.hp;
      const amount = effect.amount ?? Math.max(1, Math.floor(costBasis * clamp(effect.hpBps, 0, BASIS_POINTS) / BASIS_POINTS));
      applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: sourceId,
        damageKind: "direct",
        basePower: amount,
        trigger: "self-sacrifice",
      }, random, rules);
      return;
    }
    case "energyDisruption":
      if (targetAbilityId === undefined) {
        return;
      }
      for (const target of targets) {
        if (!target.hasSummonSkill("mhxy-super-luck") && target.hasSummonSkill("advanced-luck") && rollSummonChance(
          battle, collector, random, actionId, target.id, sourceId, "summon.luck-dodge", summonSkillValue(target, "luck", 0, 500),
        )) continue;
        applyEnergyDisruption(
          battle,
          collector,
          actionId,
          sourceId,
          target,
          // Zhuzai Chixiao II: Guiying Chanshen drains one more energy and lasts one more round.
          sourceAbility?.id.endsWith("_dark_tether") && hasSupportStarTalentSkill(battle.getUnit(sourceId), 12080)
            ? { ...effect, energyAmount: effect.energyAmount + 1, remainingRounds: effect.remainingRounds + 1 } : effect,
          targetAbilityId,
          random,
          rules,
        );
      }
      return;
    case "soulFormula":
      applySoulFormula(
        battle,
        collector,
        actionId,
        sourceId,
        effect.formula,
        targets,
        random,
        rules,
        sourceAbility,
        transformationCardId,
      );
      return;
    case "sequence": {
      // Skills that heal and apply a status (Linggu Sanjie, Luohan Jinshen, Lianhua Dushi, etc.): if the target already has the status from this skill,
      // the status cannot be applied and the whole skill has no effect on that target, heal included (WEGO setting).
      const statusParts = effect.effects.filter((part): part is Extract<AbilityEffect, { kind: "status" }> => part.kind === "status");
      if (sourceAbility !== undefined && statusParts.length > 0 && effect.effects.some((part) => part.kind === "heal")) {
        const blocked = targets.filter((target) => statusParts.some((part) => skillStatusAlreadyPresent(target, part, sourceAbility.id, sourceAbility)));
        for (const target of blocked) {
          collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id, statusId: statusParts[0]!.statusId, reason: "already-present" });
        }
        targets = targets.filter((target) => !blocked.includes(target));
      }
      const steps = battle.mode === "pve" && isYoumingDarkAuraAbilityId(sourceAbility?.id)
        ? DARK_AURA_PVE_EFFECTS : effect.effects;
      for (const nestedEffect of steps) {
        applyEffect(
          battle,
          collector,
          actionId,
          sourceId,
          nestedEffect,
          targets,
          random,
          rules,
          sourceAbility,
          targetAbilityId,
          transformationCardId,
          requestedTargetCount,
        );
      }
      return;
    }
    case "statusTransfer": {
      const caster = battle.getUnit(sourceId);
      for (const selected of targets) {
        const [target, source] = effect.mode === "negativeToSource" ? [selected, caster] : [caster, selected];
        const transferredStatuses = target.removeStatuses((status) => (
          statusIsNegative(status) && statusIsDispellable(status) && !ALCOHOL_ONLY_STATUS_IDS.has(status.statusId)
        ));
        for (const status of transferredStatuses) {
          source.applyStatusInstance(status);
          collector.emit({
            type: "StatusTransferred",
            actionId,
            sourceId,
            targetId: target.id,
            transferredTargetId: source.id,
            statusId: status.statusId,
            sourceSkillId: status.sourceSkillId,
            statusSourceId: status.sourceId,
            remainingRounds: status.remainingRounds,
          });
        }
      }
      return;
    }
    case "summon":
      if (effect.summonId === "swordGuardian") {
        summonSwordGuardian(battle, collector, actionId, sourceId, effect.label);
      }
      if (effect.summonId === "swordSpirit") {
        summonSwordSpirit(battle, collector, actionId, sourceId, effect.label);
      }
      if (effect.summonId === "underworldCompanions") {
        summonUnderworldCompanions(battle, collector, actionId, sourceId, random);
      }
      if (effect.summonId === "mountainSpirit") {
        summonMountainSpirit(battle, collector, actionId, sourceId);
      }
      return;
    case "dragonBlessing":
      for (const target of targets) {
        applyDragonBlessing(battle, collector, actionId, sourceId, target, effect);
      }
      return;
    case "setKaleidoscope":
      applySetKaleidoscope(battle, collector, actionId, sourceId, targets[0], effect, random, rules);
      return;
    case "status":
      const applyStatusEffect = (target: BattleUnit, statusEffect: Extract<AbilityEffect, { kind: "status" }>): void => {
        let adjustedEffect = statusEffect;
        if (sourceAbility?.id === TIANGONG_SUPPRESS_ABILITY_ID && statusEffect.statusId === "exorcismTower") {
          const primaryTarget = targets[0];
          const isExtraPet = primaryTarget !== undefined && target.id !== primaryTarget.id && target.kind === "summon";
          const shortenAllForPetPrimary = primaryTarget?.kind === "summon"
            && (hasSealNativeStarTalent(battle.getUnit(sourceId), 11413) || hasSealNativeStarTalent(battle.getUnit(sourceId), 11426));
          const extraOneRound = isExtraPet
            && (hasSealNativeStarTalent(battle.getUnit(sourceId), 11415) || hasSealNativeStarTalent(battle.getUnit(sourceId), 11428));
          const shortenPvpPrimary = battle.mode === "pvp"
            && primaryTarget?.id === target.id
            && (hasSealNativeStarTalent(battle.getUnit(sourceId), 11415) || hasSealNativeStarTalent(battle.getUnit(sourceId), 11428));
          if (extraOneRound) {
            adjustedEffect = { ...statusEffect, remainingRounds: 1 };
          } else if (shortenAllForPetPrimary) {
            adjustedEffect = { ...statusEffect, remainingRounds: Math.max(1, Math.floor(statusEffect.remainingRounds / 2)) };
          } else if (shortenPvpPrimary) {
            adjustedEffect = { ...statusEffect, remainingRounds: Math.max(2, statusEffect.remainingRounds - 1) };
          }
        }
        applyStatus(battle, collector, actionId, sourceId, target, adjustedEffect, random, rules, sourceAbility);
        // 3309 Shixin Gu's self-imbue and the target's gu infection are parallel effects: even if the target is immune,
        // has first-hit protection or the poison roll fails, the caster still gains four rounds of deadly-poison imbue.
        // Both current path aliases reuse native 3309; do not spread ordinary poison skills into this.
        const isDifuGuSkill = sourceAbility?.sectId === "youming_difu"
          && (sourceAbility.id.endsWith("_underworld_mark") || sourceAbility.id.endsWith("_soul_fade"));
        if (adjustedEffect.statusId === "poison" && isDifuGuSkill) {
          const source = battle.getUnit(sourceId);
          if (source.isActive()) {
            applyStatus(
              battle,
              collector,
              actionId,
              sourceId,
              source,
              { kind: "status", statusId: "poisonInfusion", remainingRounds: 4 },
              random,
              rules,
              sourceAbility,
            );
          }
        }
        // Youming Tonglv is a two-way link status: the target gets the marker first, then the caster stores the matching status
        // with the target as sourceId. Either side falling then runs through the same death-trigger chain,
        // without sourceId being written as the caster itself by mistake.
        if (adjustedEffect.statusId === "soulJourney"
          && sourceAbility?.id.includes("youming_difu") === true
          && sourceAbility.id.endsWith("_soul_journey")
          && target.id !== sourceId
          && target.statuses.some(status => status.statusId === "soulJourney" && status.sourceId === sourceId)) {
          const source = battle.getUnit(sourceId);
          // Zhuzai Brown: the Youming Tonglv target is also taunted for two rounds. The source is recorded as the dark aura so redirection rules stay consistent; no skill is passed so the aura chance is not rolled again.
          if (hasSupportStarTalentSkill(source, 9516)) {
            applyStatus(battle, collector, actionId, sourceId, target, { kind: "status", statusId: "taunted", remainingRounds: 2 },
              random, rules, undefined, "sect_youming_difu_dominion_dark_aura");
          }
          if (source.isActive()) {
            const linked = source.applyStatus(adjustedEffect, target.id, false, true, sourceAbility.id);
            collector.emit({
              type: "StatusApplied",
              actionId,
              sourceId,
              targetId: source.id,
              statusId: linked.statusId,
              sourceSkillId: linked.sourceSkillId,
              remainingRounds: linked.remainingRounds,
            });
          }
        }
      };
      if (effect.applyTo === "source") {
        applyStatusEffect(battle.getUnit(sourceId), effect);
        return;
      }
      if (effect.primaryOnly) {
        const primaryTarget = targets[0];
        if (primaryTarget) {
          applyStatusEffect(primaryTarget, effect);
        }
        return;
      }
      if (effect.secondaryOnly) {
        const [, ...secondaryTargets] = targets;
        if (effect.secondaryChanceBps === undefined) {
          for (const target of secondaryTargets) {
            applyStatusEffect(target, effect);
          }
          return;
        }
        for (const target of secondaryTargets) {
          const rollBps = readRoll(random, {
            round: battle.round,
            actionId,
            sourceId,
            targetId: target.id,
            checkId: "sect-secondary-status",
          });
          const success = rollBps < effect.secondaryChanceBps;
          collector.emit({
            type: "ChanceRolled",
            actionId,
            sourceId,
            targetId: target.id,
            checkId: "sect-secondary-status",
            probabilityBps: effect.secondaryChanceBps,
            rollBps,
            success,
          });
          if (success) {
            applyStatusEffect(target, effect);
          }
        }
        return;
      }
      if (effect.secondaryChanceBps === undefined) {
        for (const target of targets) {
          applyStatusEffect(target, effect);
        }
        return;
      }
      const [primaryTarget, ...secondaryTargets] = targets;
      if (primaryTarget) {
        applyStatusEffect(primaryTarget, effect);
      }
      for (const target of secondaryTargets) {
        const rollBps = readRoll(random, {
          round: battle.round,
          actionId,
          sourceId,
          targetId: target.id,
          checkId: "sect-secondary-status",
        });
        const success = rollBps < effect.secondaryChanceBps;
        collector.emit({
          type: "ChanceRolled",
          actionId,
          sourceId,
          targetId: target.id,
          checkId: "sect-secondary-status",
          probabilityBps: effect.secondaryChanceBps,
          rollBps,
          success,
        });
        if (success) {
          applyStatusEffect(target, effect);
        }
      }
  }
}

export function applyTransformationCard(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  source: BattleUnit,
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility?: AbilityDefinition,
  transformationCardId?: string,
  recipient = source,
): void {
  if (PLAYABLE_TRANSFORMATION_CARDS.length === 0) return;
  const requestedCard = transformationCardId === undefined
    ? undefined
    : PLAYABLE_TRANSFORMATION_CARDS.find((candidate) => candidate.itemId === transformationCardId);
  if (transformationCardId !== undefined && requestedCard === undefined) throw new PlayerError("该变身卡物种已停用。");
  const rollBps = requestedCard === undefined
    ? readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: source.id,
        targetId: recipient.id,
        checkId: "sect-status",
      })
    : undefined;
  const card = requestedCard ?? PLAYABLE_TRANSFORMATION_CARDS[Math.min(
    PLAYABLE_TRANSFORMATION_CARDS.length - 1,
    Math.floor((rollBps ?? 0) * PLAYABLE_TRANSFORMATION_CARDS.length / BASIS_POINTS),
  )];
  const removed = recipient.removeStatuses((status) => status.statusId === "transformation" || status.statusId === "transformationRevealed");
  for (const status of removed) {
    collector.emit({ type: "StatusRemoved", actionId, sourceId: source.id, targetId: recipient.id, statusId: status.statusId });
  }
  const transformation = recipient.applyStatus({
    kind: "status",
    statusId: "transformation",
    remainingRounds: 3,
    cardItemId: card.itemId,
    modelId: card.modelId,
    statModifiers: transformationStatModifiers(card, recipient.baseStats),
    ...(card.skillId ? { transformationSkillId: card.skillId } : {}),
  }, source.id, false, false, actionSkillId(collector, actionId, source.id));
  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId: source.id,
    targetId: recipient.id,
    statusId: transformation.statusId,
    sourceSkillId: transformation.sourceSkillId,
    remainingRounds: transformation.remainingRounds,
  });
  void battle;
  void rules;
  void sourceAbility;
}

/**
 * Yihun Dafa: swaps all exchangeable battle fields between two units.
 * It is the only divine skill in the reference catalog that cannot be expressed as a scalar modifier, so it is an explicit primitive.
 */
function applySwapCombatSlices(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  fields: ReadonlyArray<"hp" | "mp">,
  swapStatuses = false,
): void {
  const source = battle.findUnit(sourceId);
  if (source === undefined || !source.isActive() || !target.isActive()) {
    return;
  }

  for (const field of fields) {
    const sourceValue = field === "hp" ? source.hp : source.mp;
    const targetValue = field === "hp" ? target.hp : target.mp;
    source.setResource(field, targetValue);
    target.setResource(field, sourceValue);
    collector.emit({
      type: "CombatSliceSwapped",
      actionId,
      sourceId,
      targetId: target.id,
      field,
      sourceBefore: sourceValue,
      sourceAfter: field === "hp" ? source.hp : source.mp,
      targetBefore: targetValue,
      targetAfter: field === "hp" ? target.hp : target.mp,
    });
  }
  if (swapStatuses) {
    const sourceStatuses = source.removeStatuses(statusIsDispellable);
    const targetStatuses = target.removeStatuses(statusIsDispellable);
    for (const [from, to, statuses] of [[source, target, sourceStatuses], [target, source, targetStatuses]] as const) {
      for (const status of statuses) {
        to.applyStatusInstance(status);
        collector.emit({ type: "StatusTransferred", actionId, sourceId, targetId: from.id,
          transferredTargetId: to.id, statusId: status.statusId, sourceSkillId: status.sourceSkillId,
          statusSourceId: status.sourceId, remainingRounds: status.remainingRounds,
          ...(status.statusId === "shield" ? { amount: status.amount } : {}) });
      }
    }
  }
}

function applyTwoStageDamage(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  primaryTarget: BattleUnit,
  effect: Extract<AbilityEffect, { kind: "twoStageDamage" }>,
  random: RandomSource,
  rules: CombatRulesConfig,
  isDonghaiGroupSpell = false,
  isMowangSectSpell = false,
  element?: SpellElement,
  sourceAbility?: AbilityDefinition,
): void {
  const source = battle.getUnit(sourceId);
  const isStarfireSpreads = sourceAbility?.id === "soul_mowang_shan_starfire-spreads";
  const jadeBurnDamageMultiplierBps = sourceAbility?.id === "soul_zhenyuan_wuzhuang_jade-burns-together"
    ? 12_000
    : undefined;
  // Under Chiyue, the second Gushen deals only 70% damage to players; duocui and wind_guard Purple I remove the decay.
  const moonEchoDecays = battle.mode === "pvp"
    && (sourceAbility?.id === "sect_wuming_gu_soul_harvest_harvest" || sourceAbility?.id === "sect_wuming_gu_wind_guard_harvest")
    && !hasSealNativeStarTalent(source, 9799) && !hasNativeStarTalent(source, 9760);
  const followUpStatusId = effect.followUpRequiresStatus;
  const canFollowUp = followUpStatusId === undefined || source.hasStatus(followUpStatusId);
  const eventCountBeforeFirstStage = collector.events.length;
  applyDamage(battle, collector, {
    actionId,
    sourceId,
    targetId: primaryTarget.id,
    damageKind: effect.damageKind,
    element: element,
    abilityId: sourceAbility?.id,
    basePower: effect.firstBasePower,
    damageMultiplierBps: jadeBurnDamageMultiplierBps,
    damageTags: effect.damageTags,
    defenseIgnoreBps: effect.defenseIgnoreBps,
    isDonghaiGroupSpell,
    isMowangSectSpell,
  }, random, rules);

  const firstStageEvents = collector.events.slice(eventCountBeforeFirstStage);
  if (!canFollowUp || !source.isActive()) {
    return;
  }
  if (followUpStatusId !== undefined) {
    const removed = source.removeStatuses((status) => status.statusId === followUpStatusId, 1);
    for (const status of removed) {
      collector.emit({
        type: "StatusRemoved",
        actionId,
        sourceId,
        targetId: sourceId,
        statusId: status.statusId,
        sourceSkillId: status.sourceSkillId,
      });
    }
  }
  const firstStageBlocked = firstStageEvents.some((event) => (
    event.type === "DamageEvaded"
      && event.actionId === actionId
      && event.targetId === primaryTarget.id
  ) || (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && event.targetId === primaryTarget.id
      && event.amount === 0
      && (event.shieldAbsorbed ?? 0) > 0
  ));
  const alternativeTargets = battle.unitsOn(oppositeSide(source.side))
    .filter(unit => unit.id !== primaryTarget.id && canSelectEnemy(source, unit, sourceAbility));
  if (!isStarfireSpreads) {
    alternativeTargets.sort((left, right) => {
      const speedDifference = right.effectiveStats().speed - left.effectiveStats().speed;
      return speedDifference !== 0 ? speedDifference : left.id.localeCompare(right.id);
    });
  }
  if (!primaryTarget.isActive() && alternativeTargets.length === 0) {
    return;
  }

  const sameTargetChanceBps = clamp(
    firstStageBlocked ? effect.blockedSameTargetChanceBps : effect.sameTargetChanceBps,
    0,
    BASIS_POINTS,
  );
  // When the main target is already down there is no "stay on the original target" choice: no roll, no recorded check, just switch targets.
  let followsPrimary = false;
  if (primaryTarget.isActive()) {
    const sameTargetRollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: primaryTarget.id,
      checkId: "sect-follow-up-target",
    });
    followsPrimary = sameTargetRollBps < sameTargetChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: primaryTarget.id,
      checkId: "sect-follow-up-target",
      probabilityBps: sameTargetChanceBps,
      rollBps: sameTargetRollBps,
      success: followsPrimary,
    });
  }

  const followUpTarget = followsPrimary
    ? primaryTarget
    : isStarfireSpreads && alternativeTargets.length > 0
      ? alternativeTargets[Math.floor(readRoll(random, {
          round: battle.round,
          actionId,
          sourceId,
          targetId: primaryTarget.id,
          checkId: "sect-follow-up-target",
          hitIndex: 1,
        }) * alternativeTargets.length / BASIS_POINTS)]
        ?? alternativeTargets[0]
      : alternativeTargets[0] ?? (primaryTarget.isActive() ? primaryTarget : undefined);
  if (!followUpTarget) {
    return;
  }

  const followUpDamageMultiplierBps = isStarfireSpreads
    ? 7_000 + Math.floor(readRoll(random, {
        round: battle.round,
        actionId,
        sourceId,
        targetId: followUpTarget.id,
        checkId: "sect-follow-up-target",
        hitIndex: 1,
      }) * 2_001 / BASIS_POINTS)
    : moonEchoDecays && followUpTarget.kind === "hero" ? 7_000 : jadeBurnDamageMultiplierBps;

  applyDamage(battle, collector, {
    actionId,
    sourceId,
    targetId: followUpTarget.id,
    damageKind: effect.damageKind,
    element: element,
    abilityId: sourceAbility?.id,
    basePower: effect.secondBasePower,
    damageMultiplierBps: followUpDamageMultiplierBps,
    damageTags: effect.damageTags,
    defenseIgnoreBps: effect.defenseIgnoreBps,
    hitIndex: 1,
    isDonghaiGroupSpell,
    isMowangSectSpell,
  }, random, rules);
}

export function sealFocusBonusBps(unit: BattleUnit): number {
  return unit.statuses.reduce(
    (total, status) => status.statusId === "setSealFocus" || status.statusId === "sealFocus"
      ? total + status.sealBonusBps
      : total,
    0,
  );
}

function applyDragonBlessing(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  effect: Extract<AbilityEffect, { kind: "dragonBlessing" }>,
): void {
  if (!target.isActive() || target.hasStatus("dragonBlessingCooldown")) {
    return;
  }

  const shieldAmount = Math.max(0, Math.floor(
    target.baseStats.maxHp * Math.max(0, effect.shieldBps) / BASIS_POINTS,
  ));
  const shield = target.applyStatus({
    kind: "status",
    statusId: "shield",
    // Statuses tick after actions; +1 keeps a one-round active shield alive
    // through the next round instead of expiring at the cast's round end.
    remainingRounds: Math.max(1, effect.remainingRounds + 1),
    amount: shieldAmount,
  }, sourceId, false, false, actionSkillId(collector, actionId, sourceId));
  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId,
    targetId: target.id,
    statusId: shield.statusId,
    sourceSkillId: shield.sourceSkillId,
    remainingRounds: shield.remainingRounds,
    amount: shieldAmount,
  });

  // Status ticks happen at round end, so six ticks keep the target locked for
  // the five complete rounds following the application round.
  const cooldown = target.applyStatus({
    kind: "status",
    statusId: "dragonBlessingCooldown",
    remainingRounds: Math.max(1, effect.cooldownRounds + 1),
  }, sourceId, false, false, actionSkillId(collector, actionId, sourceId));
  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId,
    targetId: target.id,
    statusId: cooldown.statusId,
    sourceSkillId: cooldown.sourceSkillId,
    remainingRounds: cooldown.remainingRounds,
  });
}

export function applySectDamageRecovery(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  ability: AbilityDefinition,
  targets: BattleUnit[],
  rules: CombatRulesConfig,
  random: RandomSource,
): void {
  const source = battle.getUnit(sourceId);
  const goldenIron = source.statuses.find(
    (status): status is Extract<StatusInstance, { statusId: "goldenIron" }> => (
      status.statusId === "goldenIron" && status.remainingRounds > 0
    ),
  );
  const sectRecoveryBps = ability.sectId === source.sectId
    ? getSect(source.sectId)?.combatProfile?.damageRecoveryBps ?? 0 : 0;
  const isDamageAbility = containsDamageEffect(ability.effect);
  const isWumingRecovery = isDamageAbility && ability.sectId === "wuming_gu"
    && source.activeStarBurst(battle.round) === "wuming_gu/soul_harvest";
  const goldenRecovery = isDamageAbility || ability.effect?.kind === "soulFormula"
    && ability.effect.formula === "tiance-golden-iron-warhorse" ? goldenIron : undefined;
  if ((!sectRecoveryBps && !goldenRecovery && !isWumingRecovery)
    || ability.targetSide !== "enemy" || containsDamageRecovery(ability.effect)) return;

  let recovered = 0;
  let injuryRecovered = 0;
  let wumingDamage = 0;
  let wumingDefeat = false;
  for (const event of collector.events) {
    if (event.type !== "DamageApplied" || event.actionId !== actionId || event.sourceId !== sourceId
      || event.damageOrigin !== "active" || event.targetId === sourceId) continue;
    const target = battle.findUnit(event.targetId);
    if (!target || target.side === source.side) continue;
    const lostHp = Math.max(0, event.hpBefore - event.hpAfter);
    if (isWumingRecovery && event.targetId === targets[0]?.id) {
      wumingDamage += lostHp;
      wumingDefeat ||= event.hpAfter === 0;
    }
    const goldenBps = goldenRecovery && event.damageKind === "physical" && !isGhostCreature(target)
      ? goldenRecovery.damageRecoveryBps : 0;
    recovered += lostHp * Math.max(sectRecoveryBps, goldenBps);
    if (source.level >= 120) injuryRecovered += lostHp * goldenBps;
  }
  const wumingRecovery = wumingDamage * (wumingDefeat ? 8_000 : 5_000);
  const amount = Math.floor(Math.max(recovered, wumingRecovery) / BASIS_POINTS);
  if (amount <= 0) return;
  const injuryAmount = Math.floor(Math.max(injuryRecovered, wumingRecovery) / BASIS_POINTS);
  applyHeal(
    battle,
    collector,
    actionId,
    sourceId,
    battle.getUnit(sourceId),
    amount,
    rules,
    0,
    random,
    injuryAmount,
  );
}

export function containsDamageEffect(effect: AbilityEffect | undefined): boolean {
  if (!effect) {
    return false;
  }
  return effect.kind === "damage"
    || effect.kind === "multiDamage"
    || effect.kind === "twoStageDamage"
    || effect.kind === "soulFormula" && ["tiangong-thunder-shock", "tiangong-chaos-slash", "tiangong-thunder-wrath"].includes(effect.formula)
    || effect.kind === "sequence" && effect.effects.some(containsDamageEffect);
}

/** Native Piaomiao consumes its per-round allowance per whole enemy action; multiple hits and attached curses share the same immunity. */
export function nativePiaoMiaoBlocks(target: BattleUnit, round: number, actionId: string): boolean {
  const ward = target.statuses.find(status => status.statusId === "firstAttackImmune"
    && status.sourceSkillId === "sect_qixing_fangcun_talisman_guard_heavenly_seal");
  if (ward?.statusId !== "firstAttackImmune") return false;
  if (ward.consumedRound === round) return ward.blockedActionId === actionId;
  target.applyStatusInstance({ ...ward, consumedRound: round, blockedActionId: actionId });
  return true;
}

function containsDamageRecovery(effect: AbilityEffect | undefined): boolean {
  if (!effect) {
    return false;
  }
  if (effect.kind === "damage") {
    return effect.sourceHealBps !== undefined || effect.sourceHealOnDefeatBps !== undefined;
  }
  return effect.kind === "sequence" && effect.effects.some(containsDamageRecovery);
}

/** Skill injury: returns the ratio directly when guaranteed; only when chance-based (Leiling Jue) is it rolled once per target. */
function rollSkillInjury(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  actionId: string,
  sourceId: UnitId,
  targetId: UnitId,
  effect: { injuryBps?: number; injuryChanceBps?: number },
): number | undefined {
  if (effect.injuryBps === undefined) return undefined;
  if (effect.injuryChanceBps === undefined) return effect.injuryBps;
  const rollBps = readRoll(random, { round: battle.round, actionId, sourceId, targetId, checkId: "skill-injury" });
  const success = rollBps < effect.injuryChanceBps;
  collector.emit({
    type: "ChanceRolled",
    actionId,
    sourceId,
    targetId,
    checkId: "skill-injury",
    probabilityBps: effect.injuryChanceBps,
    rollBps,
    success,
  });
  return success ? effect.injuryBps : undefined;
}
