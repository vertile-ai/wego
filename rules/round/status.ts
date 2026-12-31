import { starEffectSkillId, starTalentEffectId } from "../star-talents";
import { passive, buffValues } from "../treasures";
import { getAbility, isAbilityId } from "../abilities";
import { isWholeBattleRageStatus } from "../rage-abilities";
import { Battle } from "../battle";
import { GHOST_CHILD_SEAL_DAMAGE } from "../character-runes";
import { applyGuixuFatal } from "./guixu";
import { skillCurveScale, statusRoundsAtSkillLevel, unitSkillLevel } from "../skill-level";
import { statusIsSpecial, statusIsSpecialFromSource, statusIsNegative, statusIsPositive, specialStatusFamily, specialStatusStrength, statusPolarity, statusScope } from "../status-classes";
import { isBlessingStatus, isGhostCreature, isGhostSeal, summonSkillTier, summonSkillValue } from "../summon-skills";
import { getSect } from "../sects";
import { evaluateStarTalentPhysical, isTianceStanceSkill, LIFE_BREATH_STAR_FORCE_STACKS, starTalentPhysicalRulesFor } from "../star-talent-physical";
import { guiguSealResistanceBps } from "../star-talent-guigu";
import { evaluateStarTalentMagic, hasMagicStarTalent } from "../star-talent-magic";
import { evaluateStarTalentSeal, hasSealStarSkill } from "../star-talent-seal";
import { evaluateStarTalentLingyue, hasLingyueStarSkill, lingyueAbilityKey, lingyueActionStateView } from "../star-talent-lingyue";
import { evaluateStarTalentSupport, isYoumingDarkAuraAbilityId, isWuliangLuohanAbility, WULIANG_GALAN_ABILITY_ID } from "../star-talent-support";
import { BASIS_POINTS, cultivationAdjustmentFor, calculateSealChance, DEFAULT_SEAL_CHANCE_BPS, fixedDamageMultiplier, type CombatRulesConfig } from "../rules";
import { BattleUnit, type DefeatTransition } from "../unit";
import { RECALL_PENALTY_BPS, ZIYING_SEAL_SHORTEN_CHANCE_BPS } from "../character-skills";
import type { AbilityDefinition, AbilityEffect, StatusInstance, UnitId } from "../types";
import { gainRage } from "./character-skills";
import { applyDamage } from "./damage";
import { poisonKindOf } from "./damage-reactions";
import { containsDamageEffect, nativePiaoMiaoBlocks, sealFocusBonusBps } from "./effects";
import { equipmentPassivesOf } from "./equipment";
import { lingyueBattleStateOf } from "./lingyue";
import { applyMingwangPetCurseFromOwnerCurse } from "./sect-mingwang";
import { type EventCollector, type RandomSource, SWORD_ARRAY_BLOCKED_STATUS_IDS, TIANGONG_SUPPRESS_ABILITY_ID, actionSkillId, actionSkillLevel, characterOf, clamp, friendlyOutputSectCountFor, oppositeSide, readRoll, spellSectCount } from "./shared";
import { hasJianyiStarForce, hasNativeStarTalent } from "./star-talent-physical";
import { applyStarTalentSealAfterStatus, hasSealNativeStarTalent } from "./star-talent-seal";
import { removedSealBonusBps, suppressStreakOf } from "./star-talent-seal-nodes";
import { hasSupportStarTalentSkill } from "./star-talent-support";
import { rollSummonChance, summonStatusImmunity } from "./summon-skill-effects";
import { warSoulSealResistanceBps } from "./war-soul";

/** Stable skill ID of Nizhuan Yinyang; 11711 changes only this status and is not generalized to other healing blocks. */
const WUZHUANG_YIN_YANG_REVERSAL_ABILITY_ID = "soul_zhenyuan_wuzhuang_yin-yang-reversal";
/** Seal duration breakpoint: once sect skill level reaches this, skill-level-based seals last one more round (3 -> 4). */
export const SEAL_FOURTH_ROUND_SKILL_LEVEL = 100;

/** Star-sky power shared by the three Tiangong paths. */
const TIANGONG_STAR_POWER_SKILL_ID = 7501;

export function configureStatusReplacement(battle: Battle, collector: EventCollector, random: RandomSource): void {
  const currentActionId = (): string => {
    if (collector.tickId) return collector.tickId;
    for (let index = collector.events.length - 1; index >= 0; index--) {
      const event = collector.events[index];
      if ("actionId" in event && event.actionId) return event.actionId;
    }
    return "status-replacement";
  };
  battle.configureStatusReplacement({
    random: (unit, incoming) => readRoll(random, {
      round: battle.round, sourceId: incoming.sourceId, targetId: unit.id,
      actionId: `${currentActionId()}:${incoming.statusId}`, checkId: "status-replacement",
    }) / BASIS_POINTS,
    replaced: (unit, incoming, removed) => {
      const actionId = currentActionId();
      for (const status of removed) collector.emit({
        type: "StatusRemoved", actionId, sourceId: incoming.sourceId,
        targetId: unit.id, statusId: status.statusId, replacementStatusId: incoming.statusId,
        sourceSkillId: status.sourceSkillId, replacementSourceSkillId: incoming.sourceSkillId,
        statusSourceId: status.sourceId,
        ...(status.statusId === "poison" ? { poisonKind: status.poisonKind ?? "summon" } : {}),
        ...(incoming.statusId === "poison" ? { replacementPoisonKind: incoming.poisonKind ?? "summon" } : {}),
      });
    },
  });
}


/** A normal status from the same skill is already on the target: reapplying fails without refreshing rounds; special, internal and stacking statuses are exempt. */
export function skillStatusAlreadyPresent(
  target: { readonly statuses: readonly StatusInstance[] },
  effect: Extract<AbilityEffect, { kind: "status" }>,
  appliedSkillId: string | undefined,
  sourceAbility?: AbilityDefinition,
): boolean {
  if ((sourceAbility !== undefined && statusIsSpecialFromSource(sourceAbility.id, effect.statusId))
    || statusIsSpecial({ statusId: effect.statusId })
    || statusPolarity(effect.statusId) === "internal" || STACKING_STATUS_IDS.has(effect.statusId)) return false;
  return target.statuses.some((current) => current.statusId === effect.statusId
    // Nushou lanyu 1 turns the held kuangnu special; casting the skill again still counts as the same status.
    && (current.statusId === "beastRage" || !statusIsSpecial(current))
    && statusScope(current as { attackScope?: string }) === statusScope(effect)
    && sameSkill(current.sourceSkillId, appliedSkillId));
}

/** Same-named skills of different paths in one sect (qielan zhanqi of chanxin and xuanhu) have different ids but count as one skill. */
export function sameSkill(left: string | undefined, right: string | undefined): boolean {
  if ((left ?? "") === (right ?? "")) return true;
  if (left === undefined || right === undefined || !isAbilityId(left) || !isAbilityId(right)) return false;
  const a = getAbility(left);
  const b = getAbility(right);
  return a.sectId !== undefined && a.sectId === b.sectId && a.label === b.label;
}

/** Lianhua Dushi heals before applying its status, so low HP is judged by HP before this action's heal. */
function hpBeforeActionHeal(collector: EventCollector, actionId: string, target: BattleUnit): number {
  const heal = collector.events.find(event =>
    event.type === "HealApplied" && event.actionId === actionId && event.targetId === target.id);
  return heal?.type === "HealApplied" ? heal.hpBefore : target.hp;
}

export function applyStatus(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  effect: Extract<AbilityEffect, { kind: "status" }>,
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility?: AbilityDefinition,
  sourceSkillId?: string,
): void {
  if (effect.statusId === "mowangWill" && target.hasStatus("fiendForm")) {
    emitStatusRemovals(collector,actionId,sourceId,target.id,target.removeStatuses(s => s.statusId === "fiendForm"));
  }
  const statusSource = battle.findUnit(sourceId);
  if (effect.statusId === "poison" && target.hasStatus("dragonVenomWard")) {
    collector.emit({type:"StatusBlocked", actionId,sourceId,targetId:target.id,statusId:effect.statusId,reason:"summon-immune"});
    return;
  }
  if (statusSource && statusSource.side !== target.side && target.hasStatus("sealMirror") && isSealTypeStatusId(effect.statusId)) {
    emitStatusRemovals(collector,actionId,target.id,target.id,target.removeStatuses(s => s.statusId === "sealMirror"));
    applyStatus(battle,collector,actionId,target.id,statusSource,effect,random,rules,sourceAbility,sourceSkillId);
    return;
  }
  if (statusSource !== undefined && statusSource.side !== target.side && statusIsNegative(effect)
    && !hasSealNativeStarTalent(target, 8755) && !hasSealNativeStarTalent(target, 8768)
    && nativePiaoMiaoBlocks(target, battle.round, actionId)) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id,
      statusId: effect.statusId, reason: "first-attack-immune" });
    return;
  }
  // The native text of Jiayu Shu explicitly excludes ghost summons; reuse the summon ghost check so
  // "still on the field" is not mistaken for "can receive Jiayu Shu".
  if (effect.statusId === "petCommand" && isGhostCreature(target)) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id, statusId: effect.statusId, reason: "summon-immune" });
    return;
  }
  const supportSource = battle.findUnit(sourceId);
  const is11711Reversal = effect.statusId === "healingBlocked"
    && (sourceAbility?.id ?? sourceSkillId) === WUZHUANG_YIN_YANG_REVERSAL_ABILITY_ID
    && supportSource !== undefined && hasSealStarSkill(supportSource, 11711);
  if (is11711Reversal) {
    // The native text states this node compresses self-applied Nizhuan Yinyang to 1 round; the status is also marked special,
    // so existing dispel entry points keep it undispellable through statusIsSpecial.
    effect = { ...effect, remainingRounds: 1 };
  }
  // Qiankun Biyou III (page 120 and up): self-applied Nizhuan Yinyang lasts 1 more round.
  if (effect.statusId === "healingBlocked" && (sourceAbility?.id ?? sourceSkillId) === WUZHUANG_YIN_YANG_REVERSAL_ABILITY_ID
    && supportSource !== undefined && hasSealStarSkill(supportSource, 9223)) {
    effect = { ...effect, remainingRounds: effect.remainingRounds + 1 };
  }
  // Manwu Biyou II (page 120 and up): self-applied seals last 1 more round; Xingying Xiangsui helpers use the summoner's star-sky.
  if (isSealTypeStatusId(effect.statusId) && supportSource !== undefined && supportSource.side !== target.side
    && hasSealStarSkill(supportSource, 9622)) {
    effect = { ...effect, remainingRounds: effect.remainingRounds + 1 };
  }
  let putuoPetLotusMagicReduction = false;
  if (supportSource && sourceAbility) {
    if (effect.roundsBySkillLevel) {
      effect = { ...effect, remainingRounds: statusRoundsAtSkillLevel(effect, actionSkillLevel(supportSource, sourceAbility)) };
    }
    const lingyueStatusEvaluation = evaluateStarTalentLingyue({
      actor: supportSource.toState(),
      talentIds: supportSource.toState().starTalentIds,
      pageId: supportSource.toState().starTalentPageId,
      abilityId: sourceAbility.id,
      ability: sourceAbility,
      state: lingyueActionStateView(
        lingyueBattleStateOf(supportSource),
        actionId,
        sourceAbility.id,
      ),
      isMonsterBattle: battle.mode === "pve",
      roundNumber: battle.round,
      friendlyOutputSectCount: friendlyOutputSectCountFor(battle, supportSource.side),
    });
    const lingyueStatusKey = lingyueAbilityKey(sourceAbility.id);
    if (lingyueStatusKey === "moonStrike" && effect.statusId === "attackUp") {
      // BUFF 462 uses a dedicated status so the moon-curse ambush is not mistaken for a normal attack/defense buff.
      // The sneak attack of 13045 applies only to physical attacks; +5% physical damage while stealthed.
      effect = {
        kind: "status",
        statusId: "lingyueMoonStrike",
        remainingRounds: effect.remainingRounds,
        criticalChanceBonusBps: 2_000 + lingyueStatusEvaluation.moonStrikeCriticalChanceBps,
        criticalDamageBonusBps: 3_000 + lingyueStatusEvaluation.moonStrikeCriticalDamageBps,
        physicalDamageBonusBps: lingyueStatusEvaluation.physicalDamageBonusBps,
        ambushDamageBonusBps: lingyueStatusEvaluation.ambushDamageBonusBps,
        ignoresRebound: lingyueStatusEvaluation.ignoresRebound,
      };
    }
    if (lingyueStatusKey === "moonGuard"
      && effect.statusId === "damageReduction"
      && lingyueStatusEvaluation.moonGuardDamageReductionBps > 0) {
      // The base moon-curse guard status already gives 20% damage reduction; Blue I's "effect +5%" only adds
      // 500 basis points, keeping the original status duration and target source.
      effect = {
        ...effect,
        amountBps: (effect.amountBps ?? 0) + lingyueStatusEvaluation.moonGuardDamageReductionBps,
      };
    }
    if (lingyueStatusKey === "shield" && effect.statusId === "lingyueShieldGuard") {
      // Blue/Purple consumption reads the spirit seal snapshot from before the action; the custom status carries only the confirmed heal-conversion fields.
      effect = {
        ...effect,
        remainingRounds: effect.remainingRounds + lingyueStatusEvaluation.statusDurationBonusRounds,
        damageToHealingBps: lingyueStatusEvaluation.damageToHealingBps,
        alsoRecoverInjury: lingyueStatusEvaluation.alsoRecoverInjury,
      };
    }
    if (lingyueStatusKey === "fox" && effect.statusId === "lingyueFoxHeart") {
      // The damage-dealer sect count condition of 13047 extends Huxin by one round; it does not spread to Xuandun.
      effect = {
        ...effect,
        remainingRounds: effect.remainingRounds + lingyueStatusEvaluation.statusDurationBonusRounds,
      };
    }
    if (lingyueStatusKey === "moonGuard" && effect.statusId === "damageReduction") {
      // Normal moon-curse guard is not crit-immune; only Qinghui 13045 sets this status field explicitly.
      effect = {
        ...effect,
        ...(lingyueStatusEvaluation.targetCannotBeCritical ? { targetCannotBeCritical: true } : {}),
      };
    }
    if (lingyueStatusKey === "dance"
      && effect.statusId === "danceFormation"
      && lingyueStatusEvaluation.statusDamageBonusBps > 0) {
      effect = {
        ...effect,
        damageBonusBps: (effect.damageBonusBps ?? 0) + lingyueStatusEvaluation.statusDamageBonusBps,
      };
    }
    if (lingyueStatusEvaluation.statusDurationBonusRounds > 0
      && (effect.statusId === "danceFormation" || effect.statusId === "stealthed"
        || effect.statusId === "damageReduction")) {
      effect = {
        ...effect,
        remainingRounds: effect.remainingRounds + lingyueStatusEvaluation.statusDurationBonusRounds,
      };
    }
    const learnedSupport = evaluateStarTalentSupport({ actor: supportSource.toState(), abilityId: sourceAbility.id }).rules;
    const hasSupportEffect = (skillId: number): boolean => learnedSupport.some(rule => rule.nativeSkillId === skillId);
    if ((hasSupportEffect(9500) || hasSupportEffect(9517)) && battle.mode === "pve"
      && isYoumingDarkAuraAbilityId(sourceAbility.id)
      && (effect.statusId === "shield" || effect.statusId === "tauntGuard")) effect = { ...effect, remainingRounds: effect.remainingRounds + 1 };
    if (hasSupportEffect(9002) && effect.statusId === "regeneration"
      && (sourceAbility.id === "sect_nanhai_putuo_spring_rain_rain_touch" || sourceAbility.id === "sect_nanhai_putuo_compassion_rain_touch")
      && hpBeforeActionHeal(collector, actionId, target) * BASIS_POINTS < target.baseStats.maxHp * 3_000) {
      effect = { ...effect, remainingRounds: effect.remainingRounds + 1 };
    }
    // Chunyu Chixiao II: Lianhua Dushi applied to a Dabei Zhou target lasts two more rounds.
    if (hasSupportEffect(9014) && effect.statusId === "regeneration" && sourceAbility.id.endsWith("_rain_touch")
      && target.hasStatus("greatCompassion")) effect = { ...effect, remainingRounds: effect.remainingRounds + 2 };
    // Ci'en Blue II: Lingyao Jiuzhou magic damage bonus +3% (from level 100) or +5% (level-0 page).
    if (effect.statusId === "setDamageBoost" && sourceAbility.sectId === "nanhai_putuo" && sourceAbility.id.endsWith("_flowing_step")) {
      const radianceBps = hasSupportEffect(11503) ? 500 : hasSupportEffect(9031) ? 300 : 0;
      if (radianceBps > 0) effect = { ...effect, damageBonusBps: (effect.damageBonusBps ?? 0) + radianceBps };
    }
    // Chanxin Blue III only extends the three buffs when actively used; ones added by star-sky stay at a fixed two rounds.
    if (["golden_chant", "circle_of_care", "quiet_step"].some(key => sourceAbility.id === `sect_wuliang_benediction_${key}`)
      && actionSkillId(collector, actionId, sourceId) === sourceAbility.id) {
      const extraRounds = hasSupportEffect(8619) ? 2 : hasSupportEffect(11117) ? 1 : 0;
      if (extraRounds > 0) effect = { ...effect, remainingRounds: effect.remainingRounds + extraRounds };
    }
    // Chanxin Blue I and Blue II: the first three uses of Qielan Zhanqi get +25% effect, the other node a constant +10%.
    if (sourceAbility.id === WULIANG_GALAN_ABILITY_ID && effect.statusId === "attackUp") {
      const bonusBps = (hasSupportEffect(8617) && (supportSource.starTalentBattle.wuliangGalanUses ?? 0) < 3 ? 2_500 : 0)
        + (hasSupportEffect(8618) ? 1_000 : 0);
      if (bonusBps > 0) effect = { ...effect, amount: Math.floor((effect.amount ?? 0) * (BASIS_POINTS + bonusBps) / BASIS_POINTS) };
    }
    if (hasSupportEffect(9025) && sourceAbility.sectId === "nanhai_putuo"
      && ["spring_rain", "compassion"].some(path => sourceAbility.id === `sect_nanhai_putuo_${path}_rain_field`
        || sourceAbility.id === `sect_nanhai_putuo_${path}_flowing_step`)) {
      effect = { ...effect, remainingRounds: effect.remainingRounds + 1 };
    }
    // Nuhai Chixiao I: sect buffs the user gains and sect debuffs the user applies last two more rounds.
    if (sourceAbility.sectId !== undefined && !sourceAbility.soulFormula
      && (statusIsPositive(effect) ? hasMagicStarTalent(target, 9123)
        : statusIsNegative(effect) && target.side !== supportSource.side && hasMagicStarTalent(supportSource, 9123))) {
      effect = { ...effect, remainingRounds: effect.remainingRounds + 2 };
    }
    if (hasSupportEffect(9017)
      && target.kind === "summon"
      && effect.statusId === "regeneration"
      && (sourceAbility.id === "sect_nanhai_putuo_spring_rain_rain_touch"
        || sourceAbility.id === "sect_nanhai_putuo_compassion_rain_touch")) {
      putuoPetLotusMagicReduction = true;
    }
  }
  // Qielan Zhanqi and Luohan Jinshen boosted by Jingang Yinu do not stack with the original effect.
  const wrath = target.statuses.find(status => status.statusId === "vajraWrath");
  if (wrath && ((wrath.physicalPowerBps && effect.statusId === "attackUp"
      && (sourceAbility?.id === WULIANG_GALAN_ABILITY_ID || sourceAbility?.id === "sect_wuliang_recovery_mercy_mark"))
    || (wrath.damageReductionBps && isWuliangLuohanAbility(sourceAbility?.id)))) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id, statusId: effect.statusId, reason: "already-present" });
    return;
  }
  const selfCost = sourceId === target.id && ["fatigued", "resting", "weakened", "skillLocked"].includes(effect.statusId);
  // When a normal status from the same skill is already on the target, reapplying fails without refreshing rounds, whoever casts it.
  const appliedSkillId = sourceSkillId ?? sourceAbility?.id ?? actionSkillId(collector, actionId, sourceId);
  const wholeBattle = isWholeBattleRageStatus(appliedSkillId, effect.remainingRounds);
  if (!selfCost && !is11711Reversal
    && !(effect.statusId === "poison" && (effect.poisonKind ?? poisonKindOf(battle.findUnit(sourceId))) === "magic")
    && skillStatusAlreadyPresent(target, effect, appliedSkillId, sourceAbility)) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id, statusId: effect.statusId, reason: "already-present" });
    return;
  }
  if (!wholeBattle && !selfCost && statusIsNegative(effect) && effect.remainingRounds > 2) {
    const physicalDuration = evaluateStarTalentPhysical({ actor: target.toState(), abilityId: "" }).stats;
    const sealDuration = evaluateStarTalentSeal({ actor: target.toState(), abilityId: "" }).stats;
    const reduction = Math.max(physicalDuration.negativeStatusDurationReductionRounds, sealDuration.negativeStatusDurationReductionRounds);
    if (reduction > 0) {
      effect = { ...effect, remainingRounds: Math.max(2, effect.remainingRounds - reduction) };
    }
  }
  if (isSealTypeStatusId(effect.statusId) && effect.remainingRounds > 2
    && evaluateStarTalentSupport({ actor: target.toState(), abilityId: "" }).rules.some(rule => rule.nativeSkillId === 7201)) {
    effect = { ...effect, remainingRounds: Math.max(2, Math.floor(effect.remainingRounds / 2)) };
  }
  // Nascent-spirit Wuliang: seal rounds halved; Zhenyuan Wuzhuang: negative spells one round shorter, minimum two rounds.
  if (!selfCost && isSealTypeStatusId(effect.statusId) && target.hasSummonSkill("sect-wuliang")) {
    effect = { ...effect, remainingRounds: Math.max(1, Math.floor(effect.remainingRounds / 2)) };
  }
  if (!selfCost && statusIsNegative(effect) && effect.remainingRounds > 2 && sourceAbility?.tags.includes("spell")
    && target.hasSummonSkill("sect-zhenyuan_wuzhuang")) {
    effect = { ...effect, remainingRounds: effect.remainingRounds - 1 };
  }
  const formationBlock = target.formationBlockReason(effect.statusId, sourceId);
  if (formationBlock) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id, statusId: effect.statusId, reason: formationBlock });
    return;
  }
  if (target.hasStatus("abnormalImmune") && statusIsNegative(effect)
    && !selfCost) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id, statusId: effect.statusId, reason: "abnormal-immune" });
    return;
  }
  if (effect.amountPerTargetLevel !== undefined) {
    let amountPerTargetLevel = effect.amountPerTargetLevel;
    // Zhenxie Orange II: the original Zhige / group Zhige converts the attack reduction from target level;
    // the star-sky text only says "effect +3%", so using the current WEGO percentage setting it
    // multiplies by 1.03 without changing duration or stacking.
    if (effect.statusId === "attackDown"
      && supportSource !== undefined
      && (sourceAbility?.id === "rage_ceasefire" || sourceAbility?.id === "rage_group_ceasefire")
      && (hasSealNativeStarTalent(supportSource, 11411) || hasSealNativeStarTalent(supportSource, 11424))) {
      amountPerTargetLevel *= 1.03;
    }
    effect = { ...effect, amountPerTargetLevel, amount: Math.floor(amountPerTargetLevel * target.level) };
  }
  if (effect.amountPerSkillLevel !== undefined) {
    const source = battle.findUnit(sourceId);
    effect = {
      ...effect,
      amount: Math.floor(effect.amountPerSkillLevel * actionSkillLevel(source, sourceAbility)),
    };
  }
  if (effect.missingAllyBonusBps !== undefined) {
    const source = battle.findUnit(sourceId);
    const totalAllies = source === undefined ? 0 : battle.unitsOn(source.side).length;
    const livingAllies = source === undefined
      ? 0
      : battle.unitsOn(source.side).filter((unit) => unit.isActive()).length;
    effect = {
      ...effect,
      amountBps: Math.max(0, effect.amountBps ?? 0)
        + Math.max(0, totalAllies - livingAllies) * Math.max(0, effect.missingAllyBonusBps),
    };
  }
  if ((effect.statusId === "magicImmune" || effect.statusId === "physicalImmune") && !target.isActive()) {
    return;
  }

  if (effect.statusId === "lifeGuard" && (!target.isActive() || target.hasStatus("lifeGuard"))) {
    return;
  }

  if (
    effect.statusId === "divineBlessing"
    && (target.kind !== "hero" || !target.isActive() || target.hasStatus("divineBlessing"))
  ) {
    return;
  }

  if (effect.statusId === "rageSuppressed" && !target.isActive()) {
    return;
  }

  // Moyin Shexin: if the target already acted this round, this round does not count and one more round is added.
  if (
    effect.statusId === "rageTaxed"
    && collector.events.some((event) => event.type === "ActionStarted" && event.actorId === target.id)
  ) {
    effect = { ...effect, remainingRounds: effect.remainingRounds + 1 };
  }

  if ((effect.statusId === "taunted" || effect.statusId === "tauntGuard") && !target.isActive()) {
    return;
  }

  if (effect.statusId === "lifeBreath" && !target.isActive()) {
    return;
  }

  if (effect.statusId === "spellMarked" && !target.isActive()) {
    return;
  }

  if (
    (effect.statusId === "exorcismTower" || effect.statusId === "bound")
    && !target.isActive()
  ) {
    return;
  }

  if (
    (effect.statusId === "thunderSoul" || effect.statusId === "flameSoul")
    && !target.isActive()
  ) {
    return;
  }

  if (effect.requiresStatus !== undefined && !target.hasStatus(effect.requiresStatus)) {
    return;
  }

  // Records the round Lianhua Dushi was actually applied to the target. The first tick cannot be inferred from remainingRounds===3,
  // because the low-HP extension node changes it to four rounds.
  // The per-round heal amount is the full-level value and grows along the sect skill curve like instant healing (WEGO setting).
  if (effect.statusId === "regeneration"
    && sourceAbility?.id.endsWith("_rain_touch") === true
    && effect.activeFromRound === undefined) {
    const caster = battle.findUnit(sourceId);
    effect = { ...effect, activeFromRound: battle.round,
      amount: caster === undefined ? effect.amount : skillCurveScale(effect.amount ?? 0, actionSkillLevel(caster, sourceAbility)) };
  }

  // Qiankun Star Burst: immune to all debuffs in the round it is activated.
  if (
    sourceId !== target.id
    && target.activeStarBurst(battle.round) === "zhenyuan_wuzhuang/heavenly_seal"
    && statusIsNegative({ statusId: effect.statusId } as StatusInstance)
  ) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id, statusId: effect.statusId, reason: "star-burst-immune" });
    return;
  }

  const sourceStateForSeal = isSealTypeStatusId(effect.statusId)
    ? battle.findUnit(sourceId)?.toState()
    : undefined;
  const sealSourceSectId = sourceAbility?.sectId
    ?? sourceStateForSeal?.sectId;
  if (sealImmuneBlocks(target.statuses, effect.statusId, sealSourceSectId)) {
    collector.emit({
      type: "StatusBlocked",
      actionId,
      sourceId,
      targetId: target.id,
      statusId: effect.statusId,
      reason: "seal-immune",
    });
    return;
  }

  const enemyStatus = battle.findUnit(sourceId)?.side !== target.side;
  const spellGuard = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "spellGuard" }> => (
    status.statusId === "spellGuard"
  ));
  const spellGuardBlocksStatus = enemyStatus
    && spellGuard !== undefined
    && statusIsNegative(effect)
    && (isSealTypeStatusId(effect.statusId)
      || sourceAbility?.tags.includes("spell") === true
      || sourceAbility?.tags.includes("control") === true);
  if (spellGuardBlocksStatus) {
    const probabilityBps = clamp(spellGuard.chanceBps, 0, BASIS_POINTS);
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "equipment.spell-guard",
    });
    const success = rollBps < probabilityBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "equipment.spell-guard",
      probabilityBps,
      rollBps,
      success,
    });
    if (success) {
      collector.emit({
        type: "StatusBlocked",
        actionId,
        sourceId,
        targetId: target.id,
        statusId: effect.statusId,
        reason: "spell-guard",
      });
      return;
    }
  }

  if (enemyStatus && !target.hasSummonSkill("mhxy-super-luck") && target.hasSummonSkill("advanced-luck") && statusIsNegative(effect)
    && (isSealTypeStatusId(effect.statusId) || sourceAbility?.tags.includes("control")
      || sourceAbility?.tags.includes("spell") && !containsDamageEffect(sourceAbility.effect))
    && rollSummonChance(battle, collector, random, actionId, target.id, sourceId, "summon.luck-dodge", summonSkillValue(target, "luck", 0, 500))) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id, statusId: effect.statusId, reason: "summon-immune" });
    return;
  }

  const blockedReason = target.hasStatus("buffBlocked") && statusIsPositive({ statusId: effect.statusId } as StatusInstance)
    ? "buff-blocked" as const
    : target.hasStatus("swordArray") && SWORD_ARRAY_BLOCKED_STATUS_IDS.has(effect.statusId)
      ? "sword-array" as const
      : undefined;
  if (blockedReason !== undefined) {
    collector.emit({
      type: "StatusBlocked",
      actionId,
      sourceId,
      targetId: target.id,
      statusId: effect.statusId,
      reason: blockedReason,
    });
    return;
  }

  const isGhostStomp = effect.statusId === "sealed" && isGhostCreature(target)
    && ["sect_wanshou_ling_cleave_pack_hunt", "sect_wanshou_ling_rampage_stampede"].includes(sourceAbility?.id ?? "");
  const ghostSeal = effect.statusId === "reviveBlocked" && isGhostSeal(sourceAbility);
  const immunity = isGhostStomp || ghostSeal ? undefined : summonStatusImmunity(battle, collector, actionId, sourceId, target, effect, random);
  if (immunity === "immune") {
    collector.emit({
      type: "StatusBlocked",
      actionId,
      sourceId,
      targetId: target.id,
      statusId: effect.statusId,
      reason: "summon-immune",
    });
    return;
  }
  if (!wholeBattle && immunity === "halved") {
    // Ghost skill: support effect durations received are halved, minimum 1 round.
    effect = { ...effect, remainingRounds: Math.max(1, Math.floor(effect.remainingRounds / 2)) };
  }
  // Mingwang Blue III: the user's own curse status is finally extended by one round; checked by the native node on the target,
  // so when a curse passes to a pet in the same party, the owner's node is not applied to the pet by mistake.
  if (effect.statusId === "deathTether" && hasSupportStarTalentSkill(target, 12087)) {
    effect = { ...effect, remainingRounds: effect.remainingRounds + 1 };
  }
  // Zhuzai Biyou I (level-0 page): each target the dark aura taunts adds +5% shield damage reduction.
  if (effect.statusId === "tauntGuard" && hasSupportStarTalentSkill(target, 9595)) {
    const taunted = collector.events.filter(event => event.type === "StatusApplied" && event.actionId === actionId && event.statusId === "taunted").length;
    effect = { ...effect, damageReductionBps: (effect.damageReductionBps ?? 0) + taunted * 500 };
  }
  // Moon-curse guard is a special status; Liuguang Purple I turns it into a normal buff.
  const special = is11711Reversal || (sourceAbility !== undefined && (statusIsSpecialFromSource(sourceAbility.id, effect.statusId)
    || effect.statusId === "damageReduction" && lingyueAbilityKey(sourceAbility.id) === "moonGuard"
      && !(supportSource && hasLingyueStarSkill(supportSource.toState(), 13111))));
  if (sourceId !== target.id && effect.statusId !== "rainAbundance" && !statusIsSpecial({ statusId: effect.statusId, special })
    && isBlessingStatus({ statusId: effect.statusId } as StatusInstance)
    && (target.hasSummonSkill("mhxy-super-eternity") || summonSkillTier(target, "eternity") > 0)) {
    effect = { ...effect, remainingRounds: effect.remainingRounds
      + Math.min(effect.remainingRounds, target.hasSummonSkill("mhxy-super-eternity") ? 6 : summonSkillValue(target, "eternity", 2, 4)) };
  }

  if (effect.statusId === "taunted" && supportSource && sourceAbility && isYoumingDarkAuraAbilityId(sourceAbility.id)) {
    const selected = collector.events.find(event => event.type === "TargetsSelected" && event.actionId === actionId);
    const index = selected?.type === "TargetsSelected" ? selected.targetIds.indexOf(target.id) : -1;
    const chanceBonus = evaluateStarTalentSupport({ actor: supportSource.toState(), abilityId: sourceAbility.id,
      isSelectedTarget: index === 0, actorHasSenluo: supportSource.hasStatus("senluo"),
    }).stats.statusApplicationChanceBonusBps;
    // Estimated base rates. The PvE talents guarantee the first two targets.
    const guaranteed = battle.mode === "pve" && index >= 0 && index < 2
      && (hasSupportStarTalentSkill(supportSource, 9500) || hasSupportStarTalentSkill(supportSource, 9517));
    const baseChance = index === 0 ? 6_000 : 4_000;
    effect = { ...effect, chanceBps: guaranteed ? BASIS_POINTS : clamp(baseChance + chanceBonus, 0, BASIS_POINTS) };
  }
  const isSealHit = usesSealChance(effect.statusId);
  const singleTargetSealSpell = sourceAbility?.targetSide === "enemy" && sourceAbility.maximumTargets === 1
    && (sourceAbility.sealSpell || sourceAbility.tags.includes("spell"))
    && collector.primaryTargetId === target.id;
  if (isSealHit && effect.sealRoundsBySkillLevel === true
    && actionSkillLevel(battle.getUnit(sourceId), sourceAbility) >= SEAL_FOURTH_ROUND_SKILL_LEVEL) {
    effect = { ...effect, remainingRounds: effect.remainingRounds + 1 };
  }
  // Zhuzai Star Burst: in the activation round, dark aura cast on the chosen target has 100% hit chance, +10% on non-chosen targets.
  const dominionStarBurst = sourceAbility?.id === "sect_youming_difu_dominion_dark_aura"
    && battle.findUnit(sourceId)?.activeStarBurst(battle.round) === "youming_difu/dominion";
  const dominionSelected = dominionStarBurst
    && collector.events.some((event) => event.type === "TargetsSelected" && event.actionId === actionId && event.targetIds[0] === target.id);
  const dominionCertain = dominionSelected;
  if (dominionStarBurst && !dominionSelected && effect.statusId === "taunted") {
    effect = { ...effect, chanceBps: clamp((effect.chanceBps ?? BASIS_POINTS) + 1_000, 0, BASIS_POINTS) };
  }
  // Zhenxie Biyou III's "consecutive seal reduction" applies to Xiangmo Ta's own pet target; Xiangmo Ta
  // is not a sealed status, so it is consumed at this normal status chance entry rather than the seal hit branch.
  const exorcismTowerRepeatPenaltyBps = effect.statusId === "exorcismTower"
    && sourceAbility?.id === TIANGONG_SUPPRESS_ABILITY_ID
    && target.kind === "summon"
    && supportSource !== undefined
    ? evaluateStarTalentSeal({
      actor: supportSource.toState(),
      target: target.toState(),
      abilityId: sourceAbility.id,
      ability: sourceAbility,
      suppressStreak: suppressStreakOf(battle, supportSource),
    }).stats.sealHitPenaltyBps
    : 0;
  // Xiangmo Ta and Hongyan Boming do not use the seal hit formula; success bonuses from own star-sky are added at the normal chance entry. Hongyan Boming is not a seal, so it does not take Wange Blue II's seal penalty.
  const isLament = sourceAbility?.id.endsWith("_lament") === true && effect.statusId === "reviveBlocked";
  const starStatusHitBonusBps = supportSource !== undefined && sourceAbility !== undefined && supportSource.side !== target.side
    && (isLament || effect.statusId === "exorcismTower")
    ? evaluateStarTalentSeal({ actor: supportSource.toState(), target: target.toState(), abilityId: sourceAbility.id, ability: sourceAbility,
        pansiWangeLamentUseCountThisBattle: supportSource.starTalentBattle.pansiWangeLamentUses ?? 0,
        afterRageSkill: supportSource.starTalentBattle.pansiWangeNextLamentBonusPending === true,
      }).stats.sealHitBonusBps + (isLament ? 0 : removedSealBonusBps(battle, supportSource, target))
    : 0;
  // The chance of these three statuses is rolled on later hits, not again when the status is applied.
  if (!isSealHit && effect.chanceBps !== undefined
    && !["spellGuard", "counterAttack", "fearOnFirstHit"].includes(effect.statusId)) {
    const probabilityBps = dominionCertain
      ? BASIS_POINTS
      : clamp(effect.chanceBps + starStatusHitBonusBps - exorcismTowerRepeatPenaltyBps, 0, BASIS_POINTS);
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
      if (supportSource !== undefined && isSealTypeStatusId(effect.statusId)) {
        applyStarTalentSealAfterStatus(battle, collector, actionId, supportSource, target, effect, sourceAbility, false, random, rules);
      }
      return;
    }
  }

  if (isSealHit && effect.sealAlwaysHits === true) {
    // Jianta and similar: a hit seals with no seal roll; no effect when dodged physically.
    const evaded = collector.events.some((event) => event.type === "DamageEvaded"
      && event.actionId === actionId && event.targetId === target.id);
    if (evaded) return;
  } else if (isSealHit) {
    const sourceUnit = battle.getUnit(sourceId);
    const sourceState = sourceUnit.toState();
    const sourceStats = sourceUnit.effectiveStats();
    const targetStats = target.effectiveStats();
    const deathTetherSealResistanceBps = target.statuses.reduce(
      (total, status) => status.statusId === "deathTether"
        ? Math.max(total, status.sealResistanceBps)
        : total,
      0,
    );
    const targetMowangWillStatus = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "mowangWill" }> => (
      status.statusId === "mowangWill"
    ));
    const targetBeastRageStatus = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "beastRage" }> => (
      status.statusId === "beastRage"
    ));
    const mowangWillSealVulnerabilityBps = targetMowangWillStatus?.sealVulnerabilityBps ?? 0;
    const beastRageSealVulnerabilityBps = targetBeastRageStatus?.sealVulnerabilityBps ?? 0;
    const lingyueMoonChainSealVulnerabilityBps = target.statuses.reduce((total, status) => (
      status.statusId === "lingyueMoonChain" ? total + status.sealVulnerabilityBps : total
    ), 0);
    // Chenxin Dingqi raises seal hit, seal resistance and the hit-rate cap together.
    const sourceFocusBps = sealFocusBonusBps(sourceUnit);
    const targetFocusBps = sealFocusBonusBps(target);
    const sourceCombatProfile = getSect(sourceState.sectId)?.combatProfile;
    const emptyFieldSealBonusBps = sourceState.pathId === "talisman_guard"
      && sourceAbility?.sectId === "qixing_fangcun"
      && sourceAbility.pathId === "talisman_guard"
      && sourceCombatProfile?.sealChanceBonusWhenNoEnemySealedBps !== undefined
      && !battle.unitsOn(oppositeSide(sourceUnit.side)).some((unit) => unit.isActive() && (unit.hasStatus("sealed") || unit.hasStatus("chaosSeal")))
      ? sourceCombatProfile.sealChanceBonusWhenNoEnemySealedBps
      : 0;
    const starSealInput = { actor: sourceState, target: target.toState(), abilityId: sourceAbility?.id ?? "", ability: sourceAbility,
      allies: battle.unitsOn(sourceUnit.side).map(unit => unit.toState()),
      atBattleStart: battle.round === 1, isMonsterBattle: battle.mode === "pve",
      isSingleTargetSeal: sourceAbility?.maximumTargets === 1,
      friendlyLifeBreathCount: battle.unitsOn(sourceUnit.side).filter(unit => unit.hasStatus("lifeBreath")).length,
      targetHasSectAbnormal: target.statuses.some(status => status.sourceSkillId?.startsWith(`sect_${sourceState.sectId}_`) && statusIsNegative(status)),
      targetHasPansiAbnormal: target.statuses.some(status => status.sourceSkillId?.startsWith("sect_pansi_ling_") && statusIsNegative(status)),
      targetHasAbnormal: target.statuses.some(statusIsNegative),
      noEnemySealed: !battle.unitsOn(oppositeSide(sourceUnit.side)).some(unit => unit.isActive()
        && unit.statuses.some(status => isSealTypeStatusId(status.statusId))),
      isPrimaryTarget: collector.primaryTargetId === target.id,
      dreamSealUseCount: sourceUnit.starTalentBattle.fangcunDreamSealUses ?? 0,
      fluteBonusPending: sourceUnit.starTalentBattle.tianmoFluteBonusPending === true,
      walkerYinActive: sourceUnit.runeDestinyId === "walker-yin",
      transferSealBonusActive: battle.round <= (sourceUnit.starTalentBattle.wuzhuangTransferSealUntilRound ?? 0),
      targetHasAnimalPoison: target.statuses.some(status => status.statusId === "poison" && status.poisonKind === "animal"),
      actorWasRevivedWithinRounds: sourceUnit.runeBattle.revivedRound > 0 ? battle.round - sourceUnit.runeBattle.revivedRound : undefined,
      carriesPiaoMiao: sourceUnit.hasStatus("firstAttackImmune"),
      sealUseCountThisBattle: sourceUnit.starTalentBattle.fangcunBindingLightUses ?? 0,
      fangcunBindingLightReplacementActive: sourceUnit.starTalentBattle.fangcunBindingLightReplacementRound === battle.round,
      pansiWangeLamentUseCountThisBattle: sourceUnit.starTalentBattle.pansiWangeLamentUses ?? 0,
      afterRageSkill: sourceUnit.starTalentBattle.pansiWangeNextLamentBonusPending === true,
      consecutiveSealFailureCount: sourceUnit.starTalentBattle.consecutiveSealFailureCount ?? 0,
    };
    const sourceSealStarTalent = evaluateStarTalentSeal(starSealInput);
    const targetSealStarTalent = evaluateStarTalentSeal({ actor: target.toState(), abilityId: "",
      friendlyLifeBreathCount: battle.unitsOn(target.side).filter(unit => unit.hasStatus("lifeBreath")).length,
      actorHasCelestialBarrier: target.hasStatus("setCelestialBarrier"),
      atBattleStart: battle.round === 1,
      friendlyOutputSectCount: friendlyOutputSectCountFor(battle, target.side),
    });
    // The "star-sky power" of the three Tiangong paths is a skill dodge rate, not a seal resistance rate. Seal spells are skills too,
    // so this explicit skill dodge roll is consumed first; only when it succeeds can 11412/11425
    // pass the extra 5 rage "if star-sky power triggers" to the later event. A normal seal success
    // or normal seal resistance must not be treated as 10 unconditionally.
    const starPowerDodge = [
      targetSealStarTalent,
      evaluateStarTalentPhysical({ actor: target.toState(), abilityId: "" }),
      ...(target.hasStatus("flameHeart") ? [] : [evaluateStarTalentMagic({ actor: target.toState(), abilityId: "" })]),
    ].flatMap(({ rules: starRules, stats }) => starRules
      .filter(rule => rule.nativeSkillId === TIANGONG_STAR_POWER_SKILL_ID)
      .map(rule => ({ nativeTalentId: rule.nativeTalentId, chanceBps: stats.skillDodgeRateBonusBps })))[0];
    if (sourceUnit.side !== target.side && starPowerDodge !== undefined && starPowerDodge.chanceBps > 0) {
      const skillDodgeChanceBps = clamp(starPowerDodge.chanceBps, 0, BASIS_POINTS);
      const skillDodgeRollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId,
        targetId: target.id,
        checkId: `star-talent.${starPowerDodge.nativeTalentId}.skill-evasion`,
      });
      const skillDodgeSuccess = skillDodgeRollBps < skillDodgeChanceBps;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId,
        targetId: target.id,
        checkId: `star-talent.${starPowerDodge.nativeTalentId}.skill-evasion`,
        probabilityBps: skillDodgeChanceBps,
        rollBps: skillDodgeRollBps,
        success: skillDodgeSuccess,
      });
      if (skillDodgeSuccess) {
        collector.emit({
          type: "StatusResisted",
          actionId,
          sourceId,
          targetId: target.id,
          statusId: effect.statusId,
          probabilityBps: skillDodgeChanceBps,
          rollBps: skillDodgeRollBps,
        });
        if (sourceUnit.runeDestinyId === "walker-yin" && singleTargetSealSpell) {
          sourceUnit.runeBattle.sealBonus = true;
        }
        sourceUnit.starTalentBattle.consecutiveSealFailureCount = (sourceUnit.starTalentBattle.consecutiveSealFailureCount ?? 0) + 1;
        applyStarTalentSealAfterStatus(
          battle,
          collector,
          actionId,
          sourceUnit,
          target,
          effect,
          sourceAbility,
          false,
          random,
          rules,
        );
        return;
      }
    }
    const primary = collector.primaryTargetId === target.id && (sourceAbility?.sealSpell || sourceAbility?.tags.includes("control"));
    const firstSeal = primary && battle.mode !== "pvp" && passive(sourceUnit, 3005);
    if (firstSeal) sourceUnit.starTalentBattle.firstSealAction ??= actionId;
    const sealBonus = firstSeal && sourceUnit.starTalentBattle.firstSealAction === actionId ? firstSeal[0] : 0;
    const tallyBonus = primary ? buffValues(sourceUnit, "heavenTally", 2402)?.[1] ?? 0 : 0;
    const sealCapBonus = sourceFocusBps + sourceSealStarTalent.stats.sealChanceCapBonusBps + sealBonus;
    const sealRules = sealCapBonus === 0
      ? rules
      : { ...rules, seal: { ...rules.seal, maximumChanceBps: rules.seal.maximumChanceBps + sealCapBonus } };
    // The cultivation difference between attack-magic and target magic-resist adjusts the seal roll directly, not written into secondary stats.
    const cultivationSealBonusBps = cultivationAdjustmentFor(
      "magic", sourceUnit.cultivation, target.cultivation, rules,
    ).multiplierBps - BASIS_POINTS;
    // Base skill hit only goes through the level curve; all other percentage bonuses are added or subtracted on the curve result.
    const sealChanceBps = calculateSealChance({
      baseChanceBps: effect.chanceBps ?? DEFAULT_SEAL_CHANCE_BPS,
      skillLevel: actionSkillLevel(sourceUnit, sourceAbility),
      targetLevel: target.level,
      sealHitBps: (sourceStats.sealHitBps ?? 0) + sourceFocusBps + sealBonus + tallyBonus
        + (target.hasSummonSkill("mhxy-super-alliance") || summonSkillTier(target, "alliance") > 0 ? 1_000 : 0)
        + (effect.sealChanceBonusBps ?? 0)
        + (sourceUnit.runeDestinyId === "walker-yin" && sourceUnit.runeBattle.sealBonus && singleTargetSealSpell ? 500 : 0)
        + emptyFieldSealBonusBps
        + mowangWillSealVulnerabilityBps
        + beastRageSealVulnerabilityBps
        + lingyueMoonChainSealVulnerabilityBps
        + cultivationSealBonusBps
        + removedSealBonusBps(battle, sourceUnit, target)
        + sourceSealStarTalent.stats.sealHitBonusBps - sourceSealStarTalent.stats.sealHitPenaltyBps
        - evaluateStarTalentPhysical({ actor: sourceState, abilityId: sourceAbility?.id ?? "" }).stats.sealHitPenaltyBps
        - evaluateStarTalentMagic({ actor: sourceState, abilityId: sourceAbility?.id ?? "" }).stats.sealHitPenaltyBps,
      sealResistanceBps: (targetStats.sealResistanceBps ?? 0) + warSoulSealResistanceBps(target)
        - (target.hasStatus("fiendForm") ? 1000 : 0)
        + targetSealStarTalent.stats.sealResistanceBonusBps
        + evaluateStarTalentMagic({ actor: target.toState(), abilityId: "" }).stats.sealResistanceBonusBps
        + guiguSealResistanceBps(target.toState())
        + evaluateStarTalentPhysical({ actor: target.toState(), abilityId: "",
          allies: battle.unitsOn(target.side).map(unit => unit.toState()) }).stats.sealResistanceBonusBps
        + targetFocusBps
        + deathTetherSealResistanceBps,
    }, sealRules);
    // Guomu Buwang: the same skill used on the same enemy in two consecutive rounds gets -10% seal hit the second time; hit above the bonus cap is clamped to 100% before multiplying.
    const probabilityBps = battle.recallPenalties.has(`${actionId}|${target.id}`)
      ? Math.floor(Math.min(BASIS_POINTS, sealChanceBps) * (BASIS_POINTS - RECALL_PENALTY_BPS) / BASIS_POINTS)
      : sealChanceBps;
    if (sourceAbility?.id === "sect_qixing_fangcun_talisman_guard_binding_light") {
      sourceUnit.starTalentBattle.fangcunBindingLightUses = (sourceUnit.starTalentBattle.fangcunBindingLightUses ?? 0) + 1;
    }
    let maximumAttempts = effect.retryOnResist ? 2 : 1;
    let sealSuccessDurationOverrideRounds: number | undefined;
    let starRetryUsed = false;
    let sealed = false;
    for (let attempt = 0; attempt < maximumAttempts; attempt += 1) {
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId,
        targetId: target.id,
        checkId: "seal-hit",
      });
      sealed = rollBps < probabilityBps;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId,
        targetId: target.id,
        checkId: "seal-hit",
        probabilityBps,
        rollBps,
        success: sealed,
      });
      if (sealed) {
        break;
      }
      collector.emit({
        type: "StatusResisted",
        actionId,
        sourceId,
        targetId: target.id,
        statusId: effect.statusId,
        probabilityBps,
        rollBps,
      });

      // Piaomiao Fu gives one 100% retry only on a failed "divine skill seal"; Luopo Mifu adds one at 15% only after
      // two consecutive failures. Both reuse the same max attempt count here,
      // so one skill cannot stack several extra rolls from the two nodes.
      if (attempt + 1 === maximumAttempts && !starRetryUsed) {
        const failureEvaluation = evaluateStarTalentSeal({
          ...starSealInput,
          sealFailed: true,
        });
        // 8759 is a deterministic retry and the evaluator returns the retry hook directly; 8772's
        // 15% is returned first as chance metadata, and the actual roll must be consumed by this loop.
        const piaoMiaoRetry = failureEvaluation.hooks.some((hook) => (
          starTalentEffectId(hook.nativeTalentId) === 8759 && hook.event === "fangcun-piaomiao-seal-retry"
        ));
        const doubleFailureRetry = failureEvaluation.chances.some((chance) => (
          starTalentEffectId(chance.nativeTalentId) === 8772 && chance.checkId.endsWith(".retry-seal")
        ));
        let retry = false;

        if (piaoMiaoRetry) {
          collector.emit({
            type: "ChanceRolled",
            actionId,
            sourceId,
            targetId: target.id,
            checkId: "star-talent.8759.retry-seal",
            probabilityBps: BASIS_POINTS,
            rollBps: 0,
            success: true,
          });
          retry = true;
          sealSuccessDurationOverrideRounds = failureEvaluation.ability.sealSuccessDurationOverrideRounds;
        } else if (doubleFailureRetry) {
          const retryRollBps = readRoll(random, {
            round: battle.round,
            actionId,
            sourceId,
            targetId: target.id,
            checkId: "star-talent.8772.retry-seal",
          });
          retry = retryRollBps < 1_500;
          collector.emit({
            type: "ChanceRolled",
            actionId,
            sourceId,
            targetId: target.id,
            checkId: "star-talent.8772.retry-seal",
            probabilityBps: 1_500,
            rollBps: retryRollBps,
            success: retry,
          });
        }

        if (retry) {
          maximumAttempts += 1;
          starRetryUsed = true;
        }
      }
    }
    if (sourceUnit.runeDestinyId === "walker-yin" && singleTargetSealSpell) sourceUnit.runeBattle.sealBonus = !sealed;
    sourceUnit.starTalentBattle.consecutiveSealFailureCount = sealed ? 0
      : (sourceUnit.starTalentBattle.consecutiveSealFailureCount ?? 0) + 1;
    if (!sealed) {
      applyStarTalentSealAfterStatus(
        battle,
        collector,
        actionId,
        sourceUnit,
        target,
        effect,
        sourceAbility,
        false,
        random,
        rules,
      );
      return;
    }
    if (sealSuccessDurationOverrideRounds !== undefined) {
      effect = {
        ...effect,
        remainingRounds: sealSuccessDurationOverrideRounds,
      };
    }
  }

  // Self-paid costs (fatigue, rest, skill lock, etc.) are not shortened by Ziying or the abnormal hexagram.
  if (!selfCost && isSealTypeStatusId(effect.statusId) && characterOf(target) === "murong-ziying") {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: target.id,
      targetId: target.id,
      checkId: "character-passive",
    });
    const success = rollBps < ZIYING_SEAL_SHORTEN_CHANCE_BPS;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: target.id,
      targetId: target.id,
      checkId: "character-passive",
      probabilityBps: ZIYING_SEAL_SHORTEN_CHANCE_BPS,
      rollBps,
      success,
    });
    if (success) {
      collector.emit({
        type: "CharacterPassiveTriggered",
        actionId,
        sourceId: target.id,
        targetId: target.id,
        characterId: "murong-ziying",
      });
      if (effect.remainingRounds <= 1) {
        collector.emit({
          type: "StatusBlocked",
          actionId,
          sourceId,
          targetId: target.id,
          statusId: effect.statusId,
          reason: "seal-shortened",
        });
        return;
      }
      effect = { ...effect, remainingRounds: effect.remainingRounds - 1 };
    }
  }

  // Abnormal hexagram: on receiving a normal negative status (seals included), chance to reduce its rounds by 1; with only 1 round left it is cancelled.
  // "Negative" uses the same statusIsNegative check as dispel and transfer.
  const abnormalShortenChanceBps = !wholeBattle && !selfCost && statusIsNegative(effect)
    ? clamp(equipmentPassivesOf(target).guaAbnormalShortenChanceBps ?? 0, 0, BASIS_POINTS)
    : 0;
  if (abnormalShortenChanceBps > 0) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: target.id,
      targetId: target.id,
      checkId: "guaxiang.abnormal-shorten",
    });
    const success = rollBps < abnormalShortenChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: target.id,
      targetId: target.id,
      checkId: "guaxiang.abnormal-shorten",
      probabilityBps: abnormalShortenChanceBps,
      rollBps,
      success,
    });
    if (success) {
      if (effect.remainingRounds <= 1) {
        collector.emit({
          type: "StatusBlocked",
          actionId,
          sourceId,
          targetId: target.id,
          statusId: effect.statusId,
          reason: "seal-shortened",
        });
        return;
      }
      effect = { ...effect, remainingRounds: effect.remainingRounds - 1 };
    }
  }

  // Speed hexagram: on gaining a normal buff, chance to add 1 round.
  const buffExtendChanceBps = !wholeBattle && ORDINARY_BUFF_STATUS_IDS.has(effect.statusId) && "remainingRounds" in effect
    ? clamp(equipmentPassivesOf(target).guaBuffExtendChanceBps ?? 0, 0, BASIS_POINTS)
    : 0;
  if (buffExtendChanceBps > 0) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "guaxiang.buff-extend",
    });
    const success = rollBps < buffExtendChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "guaxiang.buff-extend",
      probabilityBps: buffExtendChanceBps,
      rollBps,
      success,
    });
    if (success) {
      effect = { ...effect, remainingRounds: (effect as { remainingRounds: number }).remainingRounds + 1 } as typeof effect;
    }
  }

  // Normal buffs: regular buffs from sect support skills on allies, plus Jianxia Huzhen (Xiaoyao stealing the sword array is an intended counter).
  const stealable = effect.statusId === "swordArray" || (
    ORDINARY_BUFF_STATUS_IDS.has(effect.statusId)
      && sourceAbility?.sectId !== undefined
      && sourceAbility.tags.includes("support")
      && sourceAbility.targetSide === "ally"
  );
  if (effect.statusId === "poison" && effect.poisonKind === undefined) {
    effect = { ...effect, poisonKind: poisonKindOf(battle.findUnit(sourceId)) };
  }
  // Pansi Orange I: self-applied animal poison lasts 1 more round. This node only consumes explicit
  // animal poison status writes and does not affect magic, plant or summon poison.
  if (effect.statusId === "poison" && effect.poisonKind === "animal" && supportSource !== undefined) {
    const poisonEvaluation = evaluateStarTalentSeal({
      actor: supportSource.toState(),
      talentIds: supportSource.toState().starTalentIds,
      pageId: supportSource.toState().starTalentPageId,
      abilityId: sourceAbility?.id ?? sourceSkillId ?? "",
      applyingAnimalPoison: true,
    });
    const poisonDurationHook = poisonEvaluation.hooks.find((hook) => (
      hook.event === "pansi-animal-poison-plus-one"
    ));
    if (poisonDurationHook?.amount !== undefined) {
      effect = { ...effect, remainingRounds: effect.remainingRounds + poisonDurationHook.amount };
    }
  }
  // Pansi Orange II: Shouhu and group Shouhu effects +3%. The sect skill of that name gives damage reduction and the divine skill of that name gives physical defense; both count.
  // Only these four skills match, so other damage reduction or defense statuses do not get this node's effect by mistake.
  if (supportSource !== undefined
    && (effect.statusId === "damageReduction" && (sourceAbility?.id === "sect_pansi_ling_silk_bind_silk_step"
      || sourceAbility?.id === "sect_pansi_ling_silk_bind_dragging_web")
    || effect.statusId === "defenseUp" && (sourceAbility?.id === "rage_guard" || sourceAbility?.id === "rage_group_guard"))) {
    const guardianTalentId = [9656, 9669].find((nativeTalentId) => (
      evaluateStarTalentSeal({
        actor: supportSource.toState(),
        talentIds: supportSource.toState().starTalentIds,
        pageId: supportSource.toState().starTalentPageId,
        abilityId: sourceAbility.id,
      }).rules.some((rule) => starTalentEffectId(rule.nativeTalentId) === nativeTalentId)
    ));
    if (guardianTalentId !== undefined) {
      effect = { ...effect, amountBps: (effect.amountBps ?? 0) + 300 };
    }
  }
  // Zhuihun Pojia lowering defense (defenseDown) and Lihun Shixin lowering spiritual power (attackDown) both take Fangcun Blue II and III.
  const attributeReduction = (effect.statusId === "defenseDown" || effect.statusId === "attackDown") && supportSource
    ? evaluateStarTalentSeal({ actor: supportSource.toState(), abilityId: sourceAbility?.id ?? "" }).stats
    : undefined;
  // Wuliang Orange II: armor break from Xiejia and group Xiejia +3%.
  // This is an explicit current WEGO setting (300 basis points); it only matches the two base rage skills
  // and does not spread to other defenseDown statuses.
  const wuliangArmorBreakBonusBps = effect.statusId === "defenseDown"
    && supportSource !== undefined
    && (sourceAbility?.id === "rage_armor_break" || sourceAbility?.id === "rage_group_armor_break")
    && hasSupportStarTalentSkill(supportSource, 11110)
    ? 300
    : 0;
  if (wuliangArmorBreakBonusBps > 0) {
    effect = { ...effect, amountBps: (effect.amountBps ?? 0) + wuliangArmorBreakBonusBps };
  }
  // lanyu 2 "+5% attribute reduction" and lanyu 3 "+10% in the first round" both scale the skill's own fixed
  // reduction (200 -> 210, 220) and take nothing extra from the target's panel. The reference algorithm is unconfirmed.
  const attributeReductionBonusBps = attributeReduction?.attributeReductionBonusBps ?? 0;
  const firstRoundAttributeReductionBonusBps = attributeReduction?.firstRoundAttributeReductionBonusBps ?? 0;
  const scaleReduction = (bonusBps: number) =>
    Math.floor((effect.amount ?? 0) * (BASIS_POINTS + bonusBps) / BASIS_POINTS);
  const ordinaryReductionAmount = scaleReduction(attributeReductionBonusBps);
  if (attributeReductionBonusBps + firstRoundAttributeReductionBonusBps > 0) {
    effect = { ...effect, amount: scaleReduction(attributeReductionBonusBps + firstRoundAttributeReductionBonusBps) };
  }
  if (effect.statusId === "attackUp" && (sourceAbility?.id === "rage_incite" || sourceAbility?.id === "rage_group_incite")
    && starTalentPhysicalRulesFor(target.toState().starTalentIds ?? [], target.toState().starTalentPageId)
      .some(rule => starEffectSkillId(rule.nativeSkillId) === 11003)) {
    effect = { ...effect, amountBps: (effect.amountBps ?? 0) + 300 };
  }
  // Tiance Chixiao: attack bonus of Tuxi and Yunchou Weiwo + skill level x 1, duration +1 round.
  const tianceStance = effect.statusId === "attackUp" && isTianceStanceSkill(appliedSkillId);
  if (tianceStance || effect.statusId === "battlePlanning") {
    const learned = (id: number) => starTalentPhysicalRulesFor(target.starTalentIds ?? [], target.starTalentPageId)
      .some(rule => starTalentEffectId(rule.nativeTalentId) === id);
    if (tianceStance && (learned(8551) || learned(8513))) {
      effect = { ...effect, amount: (effect.amount ?? 0) + unitSkillLevel(target, appliedSkillId) };
    }
    if (learned(8592) || learned(8528)) effect = { ...effect, remainingRounds: effect.remainingRounds + 1 };
  }
  // Only one special status of a kind is kept: stronger replaces weaker; equal or weaker fails.
  if (effect.statusId === "speedDown" && !special) {
    const wind = passive(target, 2202);
    if (wind && rollSummonChance(battle, collector, random, actionId, target.id, target.id, "sect-status", wind[0])) return;
  }
  const candidate = target.buildStatus(effect, sourceId, stealable, special, appliedSkillId);
  // Siyao and Tianshan explicitly extend beast form as a skill effect, so it is not judged by special-status strength.
  if (statusPolarity(candidate.statusId) !== "internal" && statusIsSpecial(candidate)
    && !STACKING_STATUS_IDS.has(candidate.statusId) && candidate.statusId !== "beastForm") {
    const family = specialStatusFamily(candidate);
    const rival = target.statuses.find((current) => statusIsSpecial(current) && specialStatusFamily(current) === family);
    if (rival !== undefined && specialStatusStrength(rival) >= specialStatusStrength(candidate)) {
      collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: target.id, statusId: effect.statusId, reason: "weaker-special" });
      return;
    }
  }
  // Manwu Brown: if the target already has a debuff, this seal's first star-sky HP loss is doubled.
  const starPowerDoubled = isSealTypeStatusId(effect.statusId) && supportSource !== undefined && supportSource.side !== target.side
    && hasSealStarSkill(supportSource, 9630) && target.statuses.some(statusIsNegative);
  const hadLifeBreath = effect.statusId === "lifeBreath" && target.hasStatus("lifeBreath");
  // Jianyi star force: the hero holds one merged shengsheng buxi from any source. Gaining it gives
  // max(held layers, 5), capped at 7 by the status, and keeps the longer duration.
  if (effect.statusId === "lifeBreath" && hasJianyiStarForce(target)) {
    const held = target.removeStatuses((current) => current.statusId === "lifeBreath")
      .filter((current): current is Extract<StatusInstance, { statusId: "lifeBreath" }> => current.statusId === "lifeBreath");
    effect = {
      ...effect,
      stacks: Math.max(LIFE_BREATH_STAR_FORCE_STACKS, ...held.map((current) => current.stacks)),
      remainingRounds: Math.max(effect.remainingRounds, ...held.map((current) => current.remainingRounds)),
    };
  }
  const status = target.applyStatus(effect, sourceId, stealable, special, appliedSkillId);
  if (status.statusId === "regeneration"
    && sourceAbility?.id.endsWith("_rain_touch") === true && supportSource !== undefined
    // Lianhua Dushi added by star-sky does not count as a use; the second target of the same cast reuses the interval recorded for the first.
    && actionSkillId(collector, actionId, sourceId) === sourceAbility.id
    && supportSource.starTalentBattle.putuoLastLotusUseRound !== battle.round) {
    supportSource.starTalentBattle.putuoLotusIdleRounds = battle.round - 1 - (supportSource.starTalentBattle.putuoLastLotusUseRound ?? 0);
    supportSource.starTalentBattle.putuoLastLotusUseRound = battle.round;
  }
  // Ci'en Blue II (level-0 page): with at least two allied magic sects, Lingyao also raises magic attack by 5% of the target's spiritual power.
  if (status.statusId === "setDamageBoost" && sourceAbility?.sectId === "nanhai_putuo" && sourceAbility.id.endsWith("_flowing_step")
    && supportSource !== undefined && hasSupportStarTalentSkill(supportSource, 11503)
    && spellSectCount(battle.unitsOn(supportSource.side)) >= 2) {
    applyStatus(battle, collector, actionId, sourceId, target, { kind: "status", statusId: "attackUp", attackScope: "magic",
      remainingRounds: status.remainingRounds, amount: Math.floor((target.effectiveStats().spiritualPower ?? target.effectiveStats().magicAttack) * 500 / BASIS_POINTS),
    }, random, rules, undefined, appliedSkillId);
  }
  if ((status.statusId === "defenseDown" || status.statusId === "attackDown") && firstRoundAttributeReductionBonusBps > 0) {
    status.amountAfterFirstRound = ordinaryReductionAmount;
    target.applyStatusInstance(status);
  }
  const storedPoison = status.statusId === "poison"
    ? target.statuses.find((current): current is Extract<StatusInstance, { statusId: "poison" }> => (
      current.statusId === "poison" && current.poisonKind === status.poisonKind
    ))
    : undefined;
  if (effect.statusId === "sealed" && sourceAbility !== undefined
    && sourceAbility.id.endsWith("_heaven_net")) {
    status.disablesFlight = true;
    target.applyStatusInstance(status);
  }
  if (starPowerDoubled) {
    status.starPowerDoubled = true;
    target.applyStatusInstance(status);
  }
  // Putuo Blue III only takes effect after the pet actually gains Lianhua Dushi, reusing the existing magic damage reduction status.
  if (putuoPetLotusMagicReduction && status.statusId === "regeneration") {
    applyStatus(
      battle,
      collector,
      actionId,
      sourceId,
      target,
      { kind: "status", statusId: "damageReduction", remainingRounds: 1, amountBps: 1_000, damageKind: "magic" },
      random,
      rules,
      sourceAbility,
      sourceSkillId,
    );
  }
  const amount = status.statusId === "poison"
    ? status.damage
    : status.statusId === "bound"
      ? status.damage
    : status.statusId === "spellMarked"
      ? status.damage
    : status.statusId === "rushing"
      ? status.damageBonusBps
    : status.statusId === "dragonAbyss"
      ? status.magicAttackBonusBps
    : status.statusId === "mowangWill"
      ? status.damageBonusBps
    : status.statusId === "petCommand"
      ? status.damageBonusBps
    : status.statusId === "rageSuppressed"
      ? status.rageGainMultiplierBps
    : status.statusId === "lifeGuard"
      ? status.amount
    : status.statusId === "divineBlessing"
      ? status.hpPercentBps
    : status.statusId === "damageReduction"
      ? status.amountBps
    : status.statusId === "danceFormation"
      ? status.damageBonusBps
    : "amount" in status
      ? status.amount
      : undefined;
  const statusStacks = status.statusId === "thunderSoul" || status.statusId === "flameSoul"
    || status.statusId === "spellMarked"
    ? status.stacks
    : storedPoison?.poisonKind === "magic"
      ? storedPoison.stacks
    : status.statusId === "rushing" || status.statusId === "lifeBreath"
      ? status.stacks
    : undefined;
  const statusDamagePerLevel = status.statusId === "thunderSoul" || status.statusId === "flameSoul"
    ? status.damagePerLevel
    : undefined;
  const attackScope = status.statusId === "attackUp" || status.statusId === "attackDown"
    ? status.attackScope
    : undefined;
  const defenseScope = status.statusId === "defenseUp"
    || status.statusId === "defenseDown"
    || status.statusId === "thunderShock"
    || status.statusId === "chaosMark"
    ? status.defenseScope
    : undefined;
  const amountBps = status.statusId === "attackUp" || status.statusId === "defenseUp"
    || status.statusId === "attackDown" || status.statusId === "defenseDown" || status.statusId === "dodgeBoost" || status.statusId === "sealWeakness" || status.statusId === "accuracyDown"
    ? status.amountBps
    : undefined;
  const damageKind = status.statusId === "damageReduction" ? status.damageKind : undefined;
  const targetCannotBeCritical = status.statusId === "damageReduction"
    ? status.targetCannotBeCritical
    : undefined;
  const statusAbilityId = status.statusId === "energyBlocked" ? status.abilityId : undefined;
  const restriction = status.statusId === "sealed" ? status.restriction : undefined;
  const healingRedirectBps = status.statusId === "healingBlocked"
    ? status.healingRedirectBps
    : undefined;
  const enemyOnly = status.statusId === "magicImmune" ? status.enemyOnly : undefined;

  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId,
    targetId: target.id,
    statusId: status.statusId,
    sourceSkillId: status.sourceSkillId,
    remainingRounds: status.remainingRounds,
    ...(status.statusId === "poison" ? { poisonKind: status.poisonKind ?? "summon" } : {}),
    amount,
    ...(amountBps === undefined ? {} : { amountBps }),
    attackScope,
    defenseScope,
    damageKind,
    ...(statusAbilityId === undefined ? {} : { abilityId: statusAbilityId }),
    ...(statusStacks === undefined ? {} : { stacks: statusStacks }),
    ...(statusDamagePerLevel === undefined ? {} : { damagePerLevel: statusDamagePerLevel }),
    ...(healingRedirectBps === undefined ? {} : { healingRedirectBps }),
    ...(enemyOnly === undefined ? {} : { enemyOnly }),
    ...(targetCannotBeCritical === undefined ? {} : { targetCannotBeCritical }),
    ...(status.statusId === "divineBlessing" ? { hpPercentBps: status.hpPercentBps } : {}),
    ...(status.statusId === "mowangWill"
      ? {
          damageBonusBps: status.damageBonusBps,
          criticalChanceBonusBps: status.criticalChanceBonusBps,
          incomingDamageBonusBps: status.incomingDamageBonusBps,
          sealVulnerabilityBps: status.sealVulnerabilityBps,
        }
      : {}),
    ...(status.statusId === "beastRage"
      ? {
          damageBonusBps: status.damageBonusBps,
          criticalChanceBonusBps: status.criticalChanceBonusBps,
          incomingDamageBonusBps: status.incomingDamageBonusBps,
          sealVulnerabilityBps: status.sealVulnerabilityBps,
        }
      : {}),
    ...(status.statusId === "windLin"
      ? { sealResistanceBps: status.sealResistanceBps }
      : {}),
    ...(status.statusId === "swordIntent"
      ? {
          criticalChanceBonusBps: status.criticalChanceBonusBps,
          criticalDamageBonusBps: status.criticalDamageBonusBps,
        }
      : {}),
    ...(status.statusId === "petCommand"
      ? { damageBonusBps: status.damageBonusBps }
      : {}),
    ...(status.statusId === "danceFormation"
      ? { damageBonusBps: status.damageBonusBps }
      : {}),
    ...(status.statusId === "lingyueMoonStrike"
      ? {
          criticalChanceBonusBps: status.criticalChanceBonusBps,
          criticalDamageBonusBps: status.criticalDamageBonusBps,
          physicalDamageBonusBps: status.physicalDamageBonusBps,
          ambushDamageBonusBps: status.ambushDamageBonusBps,
          ignoresRebound: status.ignoresRebound,
        }
      : {}),
    ...(status.statusId === "lingyueMoonChain"
      ? {
          incomingDamageBonusBps: status.incomingDamageBonusBps,
          sealVulnerabilityBps: status.sealVulnerabilityBps,
          secondActionPending: status.secondActionPending,
          persistentAfterAction: status.persistentAfterAction,
        }
      : {}),
    ...(status.statusId === "lingyueBaiJie"
      ? { criticalChanceBonusBps: status.criticalChanceBonusBps }
      : {}),
    ...(status.statusId === "lingyueVoidGuard"
      ? {
          damageBonusBps: status.damageBonusBps,
          downedRecoveryDamageBonusBps: status.downedRecoveryDamageBonusBps,
          forceDownAtRoundEnd: status.forceDownAtRoundEnd,
          triggeredDowned: status.triggeredDowned,
        }
      : {}),
    ...(status.statusId === "lingyueFoxHeart"
      ? { damageBonusBps: status.damageBonusBps, defenseIgnoreBps: status.defenseIgnoreBps }
      : {}),
    ...(status.statusId === "lingyueShieldGuard"
      ? {
          damageReductionBps: status.damageReductionBps,
          damageToHealingBps: status.damageToHealingBps,
          alsoRecoverInjury: status.alsoRecoverInjury,
        }
      : {}),
    ...(status.statusId === "rageSuppressed"
      ? { rageGainMultiplierBps: status.rageGainMultiplierBps }
      : {}),
    ...(status.statusId === "boneFlame"
      ? {
          poisonChanceBps: status.poisonChanceBps,
          poisonRemainingRounds: status.poisonRemainingRounds,
          poisonDamage: status.poisonDamage,
        }
      : {}),
    ...(status.statusId === "tauntGuard"
      ? { damageReductionBps: status.damageReductionBps }
      : {}),
    ...(status.statusId === "bloodDevour"
      ? { damageIgnoreReductionBps: status.damageIgnoreReductionBps }
      : {}),
    ...(status.statusId === "goldenIron"
      ? { damageRecoveryBps: status.damageRecoveryBps, noHpCost: status.noHpCost }
      : {}),
    ...(status.statusId === "sealImmune" && status.sealSectId !== undefined
      ? { sealSectId: status.sealSectId }
      : {}),
    ...(status.statusId === "deathTether"
      ? {
          sealResistanceBps: status.sealResistanceBps,
          ...(status.nativeCurse === true ? { nativeCurse: true } : {}),
        }
      : {}),
    ...(status.statusId === "fearOnFirstHit"
      ? { chanceBps: status.chanceBps }
      : {}),
    ...(restriction === undefined ? {} : { restriction }),
  });

  // Anxi Zidian I: every 5 plant poisons this unit applies grant 5 rounds of poisonErosion.
  const poisonSource = status.statusId === "poison" && status.poisonKind === "plant" ? battle.findUnit(sourceId) : undefined;
  if (poisonSource !== undefined && poisonSource.side !== target.side && hasNativeStarTalent(poisonSource, 11300)) {
    const count = (poisonSource.starTalentBattle.tianmoPlantPoisonCount ?? 0) + 1;
    poisonSource.starTalentBattle.tianmoPlantPoisonCount = count;
    if (count % 5 === 0 && poisonSource.isActive()) {
      applyStatus(battle, collector, actionId, poisonSource.id, poisonSource,
        { kind: "status", statusId: "poisonErosion", remainingRounds: 5 }, random, rules, undefined, "star-talent.11300");
    }
  }

  // Mingwang Orange III listens for the "self gains curse" status event; the source can be the user's own skill, an on-hit
  // trigger, or another explicit status path; do not guess the source only in the caster's post-action phase.
  if (status.statusId === "deathTether" && target.isActive() && hasSupportStarTalentSkill(target, 9521)) {
    applyMingwangPetCurseFromOwnerCurse(battle, collector, actionId, target, random, rules);
  }

  // Wuzhuang Orange I: restores rage only when the target goes from none to having Shengsheng Buxi; refreshing an existing one does not trigger again.
  if (status.statusId === "lifeBreath" && !hadLifeBreath) {
    const lifeBreathEvaluation = evaluateStarTalentSeal({
      actor: target.toState(),
      talentIds: target.toState().starTalentIds,
      pageId: target.toState().starTalentPageId,
      abilityId: sourceAbility?.id ?? "star-talent-life-breath",
      ability: sourceAbility,
      gainedLifeBreath: true,
    });
    const rageHook = lifeBreathEvaluation.hooks.find((hook) => hook.event === "wuzhuang-life-breath-rage");
    if (rageHook?.amount !== undefined) {
      gainRage(collector, target, target.id, rageHook.amount, actionId);
    }
  }
  const starSealSource = battle.findUnit(sourceId);
  if (starSealSource && isSealTypeStatusId(effect.statusId)) {
    applyStarTalentSealAfterStatus(battle, collector, actionId, starSealSource, target,
      effect, sourceAbility, true, random, rules);
    if (starSealSource.runeDestinyId === "ghost-child-yin" && starSealSource.isActive() && singleTargetSealSpell
      && starSealSource.side !== target.side && target.isTargetable()) {
      const amount = GHOST_CHILD_SEAL_DAMAGE + (starSealSource.effectiveStats().fixedDamage ?? 0);
      applyDamage(battle, collector, {
        actionId,
        abilityId: sourceAbility?.id,
        sourceId,
        targetId: target.id,
        damageKind: "direct",
        damageOrigin: "active",
        trigger: "rune-destiny",
        basePower: Math.floor(amount * fixedDamageMultiplier(battle, starSealSource.side, target.side)),
      }, random, rules);
    }
  }

}

export function emitDefeatTransition(
  target: BattleUnit,
  transition: DefeatTransition,
  causeEventId: string,
  collector: EventCollector,
  actionId = "round-end",
  sourceId = target.id,
  reviveSkillId?: string,
): void {
  // Dragon tripod revenge: allied summons knocked away add stacks; revenge stops working once the unit itself triggers divine blessing or ghost.
  if (target.kind === "summon" && transition.type === "exited") target.soulBattle.knockedOut = true;
  if ((transition.type === "revived" || transition.type === "ghost") && target.hasSummonSkill("soul-revenge")) {
    target.soulBattle.revengeLost = true;
  }
  switch (transition.type) {
    case "downed":
      collector.emit({
        type: target.kind === "system" ? "SystemDowned"
          : target.kind === "nascent-spirit" ? "NascentSpiritDowned" : "HeroDowned",
        targetId: target.id,
        ...(target.kind === "hero" ? { rageAfter: target.rage } : {}),
        ...(target.injury > 0 ? { injuryAfter: target.injury } : {}),
        causeEventId,
      });
      applyGuixuFatal(target, collector, actionId);
      return;
    case "ghost":
      collector.emit({
        type: "SummonGhosted",
        targetId: target.id,
        causeEventId,
        reviveRoundsRemaining: transition.reviveRoundsRemaining,
      });
      return;
    case "revived":
      // The transition event follows the fatal-damage event, when the injury attached to the fatal hit is already settled; report the unit's actual HP,
      // not the target value computed before revival that is not yet bound by the injury cap.
      if (target.kind === "hero") {
        collector.emit({
          type: "HeroRevived",
          actionId,
          sourceId,
          targetId: target.id,
          hpAfter: target.hp,
        });
      } else if (target.kind === "nascent-spirit") {
        collector.emit({
          type: "NascentSpiritRevived",
          actionId,
          sourceId,
          targetId: target.id,
          hpAfter: target.hp,
        });
      } else {
        collector.emit({
          type: "SummonDivineRevived",
          ...(reviveSkillId && { sourceSkillId: reviveSkillId }),
          targetId: target.id,
          causeEventId,
          hpAfter: target.hp,
        });
      }
      return;
    case "exited":
      if (target.kind === "summon") {
        collector.emit({ type: "SummonExited", targetId: target.id, causeEventId, ...(transition.corpseRemoved && { corpseRemoved: true }) });
      } else {
        collector.emit({ type: "UnitExited", targetId: target.id, causeEventId, ...(transition.corpseRemoved && { corpseRemoved: true }) });
      }
  }
}

export function applySoulJourneyDefeatTrigger(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  target: BattleUnit,
  transition: DefeatTransition | null | undefined,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (transition === undefined || transition === null) {
    return;
  }

  const soulJourneyStatus = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "soulJourney" }> => (
    status.statusId === "soulJourney" && status.sourceId !== target.id
  ));
  if (soulJourneyStatus === undefined) {
    return;
  }

  applyStatus(
    battle,
    collector,
    actionId,
    soulJourneyStatus.sourceId,
    target,
    // Fear triggered by a Tonglv partner falling starts next round, since this round's actions are over;
    // resolveRound forces defense next round based on activeFromRound.
    { kind: "status", statusId: "feared", remainingRounds: 3, activeFromRound: battle.round + 1 },
    random,
    rules,
  );
}

/** Statuses that stack by layers: reapplying from the same skill adds a layer and is not blocked by "same skill already present fails". */
const STACKING_STATUS_IDS: ReadonlySet<StatusInstance["statusId"]> = new Set([
  "lifeBreath", "rushing", "thunderSoul", "flameSoul", "spellMarked",
]);

// ---------------------------------------------------------------------------
// Character skills
// ---------------------------------------------------------------------------

/** Seal-type statuses: Qionghua Jianxin shortens them, Zhimeng heals during them, provoke does not pull during them. */
const SEAL_TYPE_STATUS_IDS: ReadonlySet<StatusInstance["statusId"]> = new Set([
  "dungeonConfused",
  "sealed",
  "exorcismTower",
  "lightSleep",
  "itemSealed",
  "chaosSeal",
]);

/**
 * Normal buff kinds that Feilong Tanyun Shou can steal. Sect mechanic statuses such as beast form, shengxi, stealth and
 * longyuan, and buffs from special skills, equipment, sets, summons and character passives are special buffs and cannot be stolen.
 */
const ORDINARY_BUFF_STATUS_IDS: ReadonlySet<StatusInstance["statusId"]> = new Set([
  "attackUp",
  "defenseUp",
  "speedUp",
  "dodgeBoost",
  "damageReduction",
  "shield",
  "magicImmune",
  "lifeGuard",
  "divineBlessing",
]);

export function usesSealChance(statusId: StatusInstance["statusId"]): boolean {
  return statusId === "sealed" || statusId === "lightSleep" || statusId === "itemSealed" || statusId === "chaosSeal";
}

export function isSealTypeStatusId(statusId: StatusInstance["statusId"]): boolean {
  return SEAL_TYPE_STATUS_IDS.has(statusId);
}

/** Whether seal immunity blocks this status: only seal-type statuses; immunity tied to a sect only blocks that sect's casts. Shared by resolution and the behavior tree. */
export function sealImmuneBlocks(statuses: readonly StatusInstance[], statusId: StatusInstance["statusId"], sealSourceSectId: string | undefined): boolean {
  return isSealTypeStatusId(statusId) && statuses.some((status) => (
    status.statusId === "sealImmune"
    && (status.sealSectId === undefined || status.sealSectId === sealSourceSectId)
  ));
}

/** For the behavior tree picking seal targets: whether the target's seal or debuff immunity would block this negative status, using the same rules as resolution. */
export function immunityBlocksStatus(statuses: readonly StatusInstance[], statusId: StatusInstance["statusId"], sealSourceSectId: string | undefined): boolean {
  return statuses.some(status => status.statusId === "abnormalImmune"
    || status.statusId === "formationSkill" && status.skillId === 617) && statusIsNegative({ statusId })
    || sealImmuneBlocks(statuses, statusId, sealSourceSectId);
}

export function hasSealTypeStatus(unit: BattleUnit): boolean {
  return unit.statuses.some((status) => isSealTypeStatusId(status.statusId));
}

export function emitStatusRemovals(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  targetId: UnitId,
  removed: readonly StatusInstance[],
  removalReason?: "dispel",
): void {
  for (const status of removed) {
    if (removalReason === "dispel" && isSealTypeStatusId(status.statusId)) {
      (collector.dispelledSeals ??= []).push({ actionId, targetId, status });
    }
    collector.emit({
      type: "StatusRemoved",
      actionId,
      sourceId,
      targetId,
      statusId: status.statusId,
      sourceSkillId: status.sourceSkillId,
      ...(status.statusId === "poison" ? { poisonKind: status.poisonKind ?? "summon" } : {}),
      ...(removalReason === undefined ? {} : { removalReason }),
      statusSourceId: status.sourceId,
    });
  }
}
