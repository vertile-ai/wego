import { accordCriticalBps, pierceDefenseIgnoreBps, resolveRecoil, resolveRiposte, resolveStarKnockout, starDamageBonusBps } from "./mhxy-divine-star-effects";
import { MHXY_SUMMON_SKILLS_ENABLED } from "../mhxy-summon-skills";
import { clearsRageOnKnockdown, PROTECT_SHARE_BPS } from "../damage-rules";
import { starTalentEffectId } from "../star-talents";
import { buffValues, passive } from "../treasures";
import { calculateDodgeChanceBps, calculatePhysicalDodgeChanceBps, skillPhysicalHitBonus } from "../rules";
import { deceptionRevivalHp, necklaceRevivalHp, reviveHpAtSkillLevel, unitSkillLevel } from "../skill-level";
import { sectGuardNetSlot } from "../sect-skill-tree";
import { HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS } from "../build";
import { higherPoints, hasSoulSkill, SOUL_SKILL, soulPointsChanceBps } from "../soul-skills";
import { formationRestraintBps } from "../formations";
import { getAbility, SUMMON_SERPENT_SHADOW_ASSAULT } from "../abilities";
import { Battle } from "../battle";
import { hasTaming, tamingOf, tamingDefenseBonus, tamingReductionBps, tamingStrengthChance } from "../beast-taming";
import { hasNascentMastery } from "../nascent-spirit-traits";
import { statusIsDispellable, statusIsNegative, statusIsPositive } from "../status-classes";
import { masterySpiritBonus, meleeLifestealBps, SUMMON_SKILL, isGhostCreature, isHidden, isDefending, isSingleTargetSpell, pointsRatioBps, summonDamageBonusBps, summonIncomingDamageBonusBps, hasSneakAttack, summonDamageReductionBps, summonOutputPenaltyBps, summonSkillTier, summonSkillValue, timeFor } from "../summon-skills";
import { getInventoryItem } from "../inventory";
import { getSect } from "../sects";
import { evaluateStarTalentPhysical, starTalentPhysicalRulesFor, TIANCE_BURST_SKILLS } from "../star-talent-physical";
import { evaluateStarTalentMagic, hasMagicStarTalent } from "../star-talent-magic";
import { evaluateStarTalentSeal, hasSealStarSkill, STAR_HARVEST_SHIELD_SOURCE_IDS } from "../star-talent-seal";
import { hasXiaotianGuard, isEmptyCicada, preventedMagicDamage, recordWumingHit, wumingHitBonusBps } from "./star-talent-seal-nodes";
import { evaluateStarTalentLingyue, lingyueAbilityKey, lingyueActionStateView, lingyueDamageReductionBps } from "../star-talent-lingyue";
import { evaluateStarTalentSupport } from "../star-talent-support";
import { guiguDamageBonusBps, guiguDamageFlat } from "../star-talent-guigu";
import { fortuneDodgeBonusBps, fortuneSurvivalChanceBps } from "../fortune";
import { decodeSummonRuneEffects, type SummonRuneEffects } from "../summon-runes";
import { getSetEffect, getSetTriggerChanceBps } from "../sets";
import { defenseAt, physicalDamageMultiplierAt, physicalDodgeAt, physicalHitAt } from "../time";
import { BASIS_POINTS, addCultivationFlat, scaleCultivationDamage, calculateDamage, cultivationAdjustmentFor, applyResultVariance, DEFAULT_CRITICAL_MULTIPLIER_BPS, type CombatRulesConfig } from "../rules";
import { BattleUnit, HeroUnit, SummonUnit, createBattleUnit } from "../unit";
import { XIAOYAO_DODGE_RAGE } from "../character-skills";
import type { AbilityDefinition, AbilityEffect, AbilityId, SideId, SpellElement, StatusInstance, UnitId } from "../types";
import { applyLingerBloodline, applyXiaFury, characterDamageModifiersFor, gainRage, wakeFromLightSleep } from "./character-skills";
import { guixuIncomingDamageBonusBps, guixuLinkedAllies, guixuOutgoingDamageBonusBps } from "./guixu";
import { absorbSpellElement, applyNativeDeathTetherAfterHit, applyPoisonDetonation } from "./damage-reactions";
import { nativePiaoMiaoBlocks } from "./effects";
import { equipmentPassivesOf, rollRuneDestiny } from "./equipment";
import { applyHeal, applyResolvedHeal, healingReceivedBpsOf, withHealingReceived } from "./healing";
import { lingyueBattleStateOf } from "./lingyue";
import { applyMingwangHeavyHitCurse } from "./sect-mingwang";
import { hasTianceAmbush } from "./sect-tiance";
import { isWumingHaoming } from "./sect-wuming";
import { type DamageRequest, type EventCollector, type RandomSource, type StarTalentDamageEvent, characterOf, clamp, consumeDouturnFirstAction, damageOriginOf, friendlyOutputSectCountFor, oppositeSide, readRoll, traitOf } from "./shared";
import { applySoulCounterAttack, applySoulSkillsOnHit, applySoulStealOnHit, soulDamageResultBonusBps } from "./soul-skill-effects";
import { transferFangcunMarks } from "./star-talent-curse";
import { actionTriggeredStarTalent } from "./star-talent-magic";
import { applyStarTalentPhysicalAfterIncomingDamage, hasNativeStarTalent, starTalentRoll } from "./star-talent-physical";
import { emitStarTalentStatusApplied, hasSealNativeStarTalent } from "./star-talent-seal";
import { applyPutuoLotusTransferOnDefeat, applyPutuoRadianceDefeatRage, hasSupportStarTalentSkill } from "./star-talent-support";
import { triggerWarSoulTrueBody, warSoulDamageBonusBps, warSoulDamageReductionBps } from "./war-soul";
import { applySoulJourneyDefeatTrigger, applyStatus, emitDefeatTransition, emitStatusRemovals, hasSealTypeStatus } from "./status";
import { nascentSectAttackBonus, nascentSectDefenseIgnoreBps, nascentSectResultBonusBps, hasNascentSect } from "./nascent-sect-passives";
import { applyFrenzy, applySummonAid, applySummonDistantStrike, applySummonOnHit, applyTamingStrike, isMeleePhysical, refreshSummonStatus, rollSummonChance } from "./summon-skill-effects";
import { canSelectEnemy, isFangcunSpellMarkFrom } from "./targets";
import { emitTowerStatusApplied, resolveTowerPuppetExit } from "./tower";
import { bossGuardBps } from "./star-boss";

const SERPENT_SHADOW_CRITICAL_MULTIPLIER_BPS = 15_000;

const ISOLATED_FIRST_HIT_BONUS_BPS = 2_000;

/** Shadow bind star power (7401): damage bonus when the backpack holds a usable hidden weapon; the source text only says "further raises", so the value is a WEGO setting. */
const HIDDEN_WEAPON_STAR_DAMAGE_BPS = 1_000;

/** Raging flame star burst: spell crit and physical dodge chances of the star power each +15%. */
const ERUPTION_STAR_BURST_BONUS_BPS = 1_500;
/** Dominion star burst: damage reduction of dark guard (taunt damage reduction) +10 percentage points. */
const DOMINION_STAR_BURST_SHIELD_REDUCTION_BONUS_BPS = 1_000;

/** Official material for cloud pierce only confirms a chance to ignore damage reduction; the chance is a WEGO setting, unconfirmed against the reference game. */
const SET_CLOUD_PIERCE_CHANCE_BPS = 2_500;

export function applyBoundActionDamage(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  bound: Extract<StatusInstance, { statusId: "bound" }> | undefined,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (
    bound === undefined
    || !actor.isActive()
    || ["defend", "useItem"].includes(ability.id)
  ) {
    return;
  }

  applyDamage(battle, collector, {
    actionId,
    sourceId: actor.id,
    targetId: actor.id,
    damageKind: "direct",
    basePower: bound.damage,
    trigger: "bound",
    recordSpellMark: false,
  }, random, rules);
}

function countHeroesOnPath(battle: Battle, side: SideId, sectId: string, pathId: string | undefined): number {
  return battle.unitsOn(side).filter(unit => unit instanceof HeroUnit && unit.sectId === sectId && unit.pathId === pathId).length;
}

/**
 * Placeholder for a caster who has left the field: keeps the original id and uses neutral values
 * for everything else, so every caster-based bonus branch naturally falls to zero.
 */
function departedSourceUnit(sourceId: UnitId, targetSide: SideId, mode: Battle["mode"]): BattleUnit {
  return createBattleUnit({
    id: sourceId,
    label: sourceId,
    side: targetSide === "ours" ? "enemy" : "ours",
    kind: "system",
    condition: "downed",
    baseStats: {
      maxHp: 0,
      maxMp: 0,
      physicalAttack: 0,
      physicalDefense: 0,
      magicAttack: 0,
      magicDefense: 0,
      speed: 0,
    },
    hp: 0,
    mp: 0,
    rage: 0,
    statuses: [],
  }, mode);
}

const OWNER_PROTECT_BASE_BPS = 250;
/** Automatic protect chance from friendship: logarithmic growth that slows over time, uncapped; 40% at friendship 10000. */
const AUTO_PROTECT_REFERENCE_BPS = 4_000;
const AUTO_PROTECT_REFERENCE_FRIENDSHIP = 10_000;
const AUTO_PROTECT_FRIENDSHIP_STEP = 100;

function autoProtectFriendshipBps(friendship: number): number {
  return AUTO_PROTECT_REFERENCE_BPS * Math.log(1 + friendship / AUTO_PROTECT_FRIENDSHIP_STEP)
    / Math.log(1 + AUTO_PROTECT_REFERENCE_FRIENDSHIP / AUTO_PROTECT_FRIENDSHIP_STEP);
}

/** Tiance lanyu 3: +3% damage dealt by allied heroes, not stacking across holders; the cangfeng version requires at least three allied damage-dealing sects. */
function tianceTeamDamageBonusBps(battle: Battle, source: BattleUnit): number {
  return source.kind === "hero" && battle.unitsOn(source.side).some(unit => unit.isActive() && (
    hasNativeStarTalent(unit, 8541)
    || (hasNativeStarTalent(unit, 8596) || hasNativeStarTalent(unit, 11009)) && friendlyOutputSectCountFor(battle, source.side) >= 3
  )) ? 300 : 0;
}

interface Protection {
  protector: BattleUnit;
  /** Damage transferred to the protector before rune modifiers. */
  protectorAmount: number;
  /** Damage left on the original target after rune modifiers. */
  targetAmount: number;
  trigger: "protect" | "auto-protect";
}

/**
 * Resolves protect after the dodge check of an enemy single-target physical attack, using the computed damage: manual protect first, otherwise an automatic protect roll.
 * Automatic protection requires both units to survive the split. Only hero-to-hero rolls use friendship and projected HP.
 */
function resolveProtection(
  battle: Battle, collector: EventCollector, request: DamageRequest,
  source: BattleUnit, target: BattleUnit, amount: number, random: RandomSource,
): Protection | undefined {
  if (amount <= 0 || request.damageKind !== "physical" || (request.targetCount ?? 1) !== 1
    || request.towerGuardRedirected === true || request.guixuLinkShared === true
    || source.side === target.side
    || target.hasStatus("isolated") || hasTianceAmbush(target) || hasTianceAmbush(source)
    || target.statuses.some(status => status.statusId === "sealed" && status.sourceSkillId?.endsWith("_web_slow"))) return undefined;
  if (battle.unitsOn(source.side).some(unit => unit.isActive() && unit.hasStatus("boundlessDomain"))) return undefined;
  // Anxi biyou 2: physical attacks at night or while stealthed ignore protect.
  if (hasNativeStarTalent(source, 8882) && ((source.entryTime ?? battle.time).isNight || source.hasStatus("stealthed"))) return undefined;
  const split = (protector: BattleUnit) => {
    const rate = hasSoulSkill(protector, "dragon-guard") ? SOUL_SKILL.dragonGuardProtectBps : PROTECT_SHARE_BPS;
    const share = Math.floor(amount * rate * (source.hasSummonSkill("bamboo-break") ? 0.7 : 1) / BASIS_POINTS);
    let targetAmount = amount - share;
    if (source.runeDestinyId === "war-god-yang") targetAmount = Math.floor(targetAmount * 1.2);
    if (target.runeDestinyId === "war-god-yin") targetAmount = Math.floor(targetAmount * 0.8);
    return { protectorAmount: share, targetAmount };
  };
  for (const [protector, guard] of battle.protections) {
    if (guard.targetId === target.id && protector.side === target.side && battle.findUnit(protector.id) === protector
      && protector.isTargetable() && !protector.actionSkipReason(getAbility("protect"), battle.round)) {
      if (guard.singleUse) battle.protections.delete(protector);
      return { protector, ...split(protector), trigger: "protect" };
    }
  }

  const eligible = (unit: BattleUnit) => {
    if (!(unit instanceof HeroUnit) || unit.side !== target.side || unit === target
      || !unit.isTargetable() || battle.protections.has(unit)) return false;
    const { protectorAmount, targetAmount } = split(unit);
    return unit.hp > protectorAmount && target.hp > targetAmount;
  };
  let protector: BattleUnit | undefined;
  let probabilityBps: number;
  if (target instanceof HeroUnit) {
    const friendship = (unit: BattleUnit) => target.friendships?.[unit.id] ?? 0;
    protector = battle.unitsOn(target.side)
      .filter(unit => friendship(unit) > 0 && eligible(unit))
      .sort((a, b) => friendship(b) - friendship(a) || a.id.localeCompare(b.id))[0];
    if (!protector) return undefined;
    const maxHp = target.effectiveStats().maxHp;
    const lostBps = maxHp <= 0 ? BASIS_POINTS
      : BASIS_POINTS - Math.floor(Math.max(0, target.hp - amount) * BASIS_POINTS / maxHp);
    probabilityBps = Math.floor(autoProtectFriendshipBps(friendship(protector)) * lostBps / BASIS_POINTS);
  } else if (target.kind === "summon" && target.summonOwnerId) {
    protector = battle.findUnit(target.summonOwnerId);
    if (!protector || !eligible(protector)) return undefined;
    probabilityBps = OWNER_PROTECT_BASE_BPS + (target.baseStats.dragonProtectionChanceBps ?? 0);
  } else return undefined;
  probabilityBps = Math.min(BASIS_POINTS, probabilityBps);
  if (probabilityBps <= 0) return undefined;
  const rollBps = readRoll(random, {
    round: battle.round, actionId: request.actionId, sourceId: protector.id, targetId: target.id,
    checkId: "auto-protect", damageKind: request.damageKind, hitIndex: request.hitIndex,
  });
  const success = rollBps < probabilityBps;
  collector.emit({
    type: "ChanceRolled", actionId: request.actionId, sourceId: protector.id, targetId: target.id,
    checkId: "auto-protect", probabilityBps, rollBps, success,
    ...(request.hitIndex === undefined ? {} : { hitIndex: request.hitIndex }),
  });
  return success
    ? { protector, ...split(protector), trigger: "auto-protect" }
    : undefined;
}

export function applyDamage(
  battle: Battle,
  collector: EventCollector,
  request: DamageRequest,
  random: RandomSource,
  rules: CombatRulesConfig,
): ReturnType<BattleUnit["applyDamage"]> {
  const requestedTarget = battle.getUnit(request.targetId);
  // Qianren's huiming status itself still uses the generic reviveBlocked; only the marker written by the qianren
  // source also disables life-saving / unyielding, so other revive blocks such as fangcun's do not get the same effect.
  const wumingHaoming = requestedTarget.statuses.some(isWumingHaoming);

  // Split after the original target's modifiers and before shields. The target keeps the rounding remainder.
  const linkSource = battle.findUnit(request.sourceId);
  if (request.guixuLinkShared !== true && linkSource !== undefined
    && linkSource.side !== requestedTarget.side && (request.damageKind === "physical" || request.damageKind === "magic")) {
    const linked = guixuLinkedAllies(battle, requestedTarget);
    if (linked.length > 0) {
      const members = linked.length + 1;
      let computed = 0;
      const resolution = applyDamage(battle, collector, { ...request, guixuLinkShared: true,
        splitLinkedDamage(amount) {
          computed = Math.floor(amount / members);
          return amount - computed * linked.length;
        },
      }, random, rules);
      if (computed > 0) {
        for (const ally of linked) {
          if (!ally.isActive() || !ally.isTargetable()) continue;
          applyDamage(battle, collector, { actionId: request.actionId, sourceId: request.sourceId, targetId: ally.id,
            damageKind: "direct", basePower: computed, trigger: "guixu-link", guixuLinkShared: true }, random, rules);
        }
      }
      return resolution;
    }
  }

  const starAbility = request.abilityId === undefined ? undefined : getAbility(request.abilityId);
  const isExplicitSingleTargetAttack = starAbility === undefined
    ? (request.targetCount ?? 1) <= 1
    : starAbility.targetSelection === undefined && starAbility.maximumTargets <= 1;
  // Guards intercept only opposing single-target physical attacks. Group,
  // magic, and same-side damage do not redirect; the flag stops guard loops.
  const sourceForGuard = battle.findUnit(request.sourceId);
  if (
    request.towerGuardRedirected !== true
    && isExplicitSingleTargetAttack
    && request.damageKind === "physical"
    && (request.targetCount ?? 1) === 1
    && sourceForGuard !== undefined
    && sourceForGuard.side !== requestedTarget.side
    && requestedTarget.isTargetable()
    && !requestedTarget.hasTowerMechanic("guard-protect")
    && !requestedTarget.hasStatus("isolated")
    && !hasTianceAmbush(requestedTarget) && !hasTianceAmbush(sourceForGuard)
    && !requestedTarget.statuses.some(status => status.statusId === "sealed" && status.sourceSkillId?.endsWith("_web_slow"))
  ) {
    const guard = battle.unitsOn(requestedTarget.side)
      .filter((unit) => (
        unit.id !== requestedTarget.id
        && unit.isTargetable()
        && unit.hasTowerMechanic("guard-protect")
      ))
      .sort((left, right) => left.id.localeCompare(right.id))[0];
    if (guard !== undefined) {
      collector.emit({
        type: "TargetRedirected",
        actionId: request.actionId ?? `r${battle.round}-tower-guard`,
        actorId: request.sourceId,
        requestedTargetId: requestedTarget.id,
        forcedTargetId: guard.id,
        reason: "tower-guard",
      });
      return applyDamage(
        battle,
        collector,
        { ...request, targetId: guard.id, towerGuardRedirected: true },
        random,
        rules,
      );
    }
  }

  const target = requestedTarget;
  if (!target.isTargetable()) {
    return null;
  }
  // A successful jiling ignores ordinary buffs for this hit and bypasses part of damage reduction.
  const silenceSource = battle.findUnit(request.sourceId);
  if (request.soulSilenceResolved !== true && silenceSource !== undefined && silenceSource.side !== target.side
    && request.damageKind === "magic" && request.actionId !== undefined && request.trigger === undefined
    && isSingleTargetSpell(request.abilityId) && hasSoulSkill(silenceSource, "silence-spirit")
    && rollSummonChance(battle, collector, random, request.actionId, silenceSource.id, target.id, "soul.silence-spirit",
      SOUL_SKILL.silenceSpiritChanceBps)) {
    const suspended = target.removeStatuses(status => statusIsPositive(status) && statusIsDispellable(status));
    const resolution = applyDamage(battle, collector, { ...request, soulSilenceResolved: true }, random, rules);
    if (target.isActive()) {
      for (const status of suspended) if (!target.hasStatus(status.statusId)) target.applyStatusInstance(status);
    }
    if (resolution) applySoulStealOnHit(battle, collector, request, silenceSource, target, random);
    return resolution;
  }

  // Douzhuan xingyi intercepts a whole enemy action; applyEffect already intercepts non-damage parts such as statuses and seals,
  // so this covers follow-up segments that enter the damage pipeline directly, with a per-action marker so multi-hit actions consume it only once.
  if (consumeDouturnFirstAction(battle, collector, request.actionId, request.sourceId, target)) {
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: "first-attack-immune",
    });
    return null;
  }

  const magicBypassSource = battle.findUnit(request.sourceId);
  const magicBypassAbility = request.abilityId === undefined ? undefined : getAbility(request.abilityId);
  const bypassMagicMitigation = request.bypassMagicMitigation === true
    || (request.damageKind === "magic" && magicBypassSource !== undefined
      && evaluateStarTalentMagic({ actor: magicBypassSource.toState(), abilityId: request.abilityId ?? "",
        ability: magicBypassAbility, target: target.toState(), isMonsterBattle: battle.mode === "pve",
        friendlyWindLightningPathMemberCount: countHeroesOnPath(battle, magicBypassSource.side, "lingxiao_tiangong", "wind_lightning"),
        targetHasFlameSoul: target.statuses.some(status => status.statusId === "flameSoul" && status.sourceId === magicBypassSource.id),
      }).damage.bypassMagicMitigation);

  const isFrenzyAttack = (request.actionId !== undefined && request.trigger === undefined
    && (request.damageKind === "physical" || request.damageKind === "magic"))
    || ["combo", "magic-combo", "azure-luan", "pursuit", "puppet-chase", "taming-chain", "taming-agility", "taming-victory"].includes(request.trigger ?? "");
  const frenzyTriggered = !request.frenzyHandledByGroup && isFrenzyAttack
    && sourceForGuard !== undefined && sourceForGuard.side !== target.side
    && applyFrenzy(battle, collector, request.actionId, sourceForGuard, target.id, false, random, request.hitIndex);

  if (
    sourceForGuard !== undefined
    && sourceForGuard.side !== target.side
    && target.hasTowerMechanic("thief-reprisal")
    && !sourceForGuard.statuses.some((status) => (
      status.statusId === "towerThiefPermit" && status.sourceId === target.id
    ))
  ) {
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: "thief-restriction",
    });
    return null;
  }

  // Freeze from hanfeng xiying: cannot be hit by any attack.
  if (target.hasStatus("formationFrozen") && sourceForGuard !== undefined && sourceForGuard.side !== target.side) {
    collector.emit({ type: "DamagePrevented", trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId, sourceId: request.sourceId, targetId: target.id,
      damageKind: request.damageKind, reason: "formation-frozen" });
    return null;
  }
  const firstAttackImmune = target.statuses.find((status) => status.statusId === "firstAttackImmune");
  let piaoMiaoFirstDamageReductionBps = 0;
  const isActiveEnemyAttack = sourceForGuard !== undefined
    && sourceForGuard.side !== target.side
    && request.trigger === undefined
    && request.actionId !== undefined
    && (request.damageKind === "physical" || request.damageKind === "magic" || request.damageKind === "direct");
  const isNativePiaoMiao = firstAttackImmune?.sourceSkillId === "sect_qixing_fangcun_talisman_guard_heavenly_seal";
  if (firstAttackImmune !== undefined && isActiveEnemyAttack
    && !(bypassMagicMitigation && request.damageKind === "magic")
    && (isNativePiaoMiao ? nativePiaoMiaoBlocks(target, battle.round, request.actionId!)
      : request.damageKind !== "direct")) {
    if (!isNativePiaoMiao) {
      target.removeStatuses((status) => status.statusId === "firstAttackImmune", 1);
      collector.emit({
      type: "StatusRemoved",
      actionId: request.actionId ?? "round-end",
      sourceId: firstAttackImmune.sourceId,
      targetId: target.id,
      statusId: firstAttackImmune.statusId,
      });
    }
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: "first-attack-immune",
    });
    if (hasSealNativeStarTalent(target, 8755) || hasSealNativeStarTalent(target, 8768)) {
      // 8755/8768 replace piaomiao charm's first-attack immunity with a 20% reduction of the first damage;
      // the status is still consumed once so later attacks do not keep the effect.
      piaoMiaoFirstDamageReductionBps = 2_000;
    } else {
      return null;
    }
  }

  if (request.damageKind === "physical" && target.hasTowerMechanic("physical-immune")) {
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: "physical-immune",
    });
    return null;
  }

  if (request.damageKind === "physical" && target.hasStatus("physicalImmune")) {
    const physicalImmune = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "physicalImmune" }> => (
      status.statusId === "physicalImmune"
    ));
    if (physicalImmune?.hitsRemaining !== undefined) {
      const remaining = physicalImmune.hitsRemaining - 1;
      if (remaining <= 0) {
        const removed = target.removeStatuses((status) => status.statusId === "physicalImmune", 1);
        for (const status of removed) {
          collector.emit({
            type: "StatusRemoved",
            actionId: request.actionId ?? "round-end",
            sourceId: request.sourceId,
            targetId: target.id,
            statusId: status.statusId,
            sourceSkillId: status.sourceSkillId,
          });
        }
      } else {
        target.applyStatusInstance({ ...physicalImmune, hitsRemaining: remaining });
      }
    }
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: "physical-immune",
    });
    return null;
  }

  if (request.damageKind === "magic" && !bypassMagicMitigation && target.hasTowerMechanic("magic-immune")) {
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: "magic-immune",
    });
    return null;
  }

  const mirrorSource = battle.findUnit(request.sourceId);
  const mirrorAbility = request.abilityId === undefined ? undefined : getAbility(request.abilityId);
  const lingyueIgnoresRebound = mirrorSource?.statuses.some((status) => (
    status.statusId === "lingyueMoonStrike" && status.ignoresRebound === true
  )) === true;
  const mirrorFlower = request.damageKind === "magic" && !bypassMagicMitigation && request.trigger !== "thorn-ward"
    && !(mirrorSource && (hasSneakAttack(mirrorSource) || lingyueIgnoresRebound))
    ? target.statuses.find(
        (status): status is Extract<StatusInstance, { statusId: "mirrorFlower" }> => (
          status.statusId === "mirrorFlower"
            && !(status.randomEnemyTarget && (
              !mirrorAbility || (status.sourceSkillId?.startsWith("set_") && (mirrorAbility.tags.includes("rage") || mirrorAbility.divineSkill))
            ))
        ),
      )
    : undefined;
  if (mirrorFlower !== undefined) {
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: "magic-immune",
    });
    if (target.isActive()
      && hasSealNativeStarTalent(target, 9672)
      && mirrorFlower.starTalentRetentionUsed !== true) {
      target.applyStatusInstance({ ...mirrorFlower, starTalentRetentionUsed: true });
      // The blocked spell damage is computed from both units' stats and fully converted into HP; each reflection status triggers only once.
      applyHeal(
        battle,
        collector,
        request.actionId ?? "round-end",
        target.id,
        target,
        preventedMagicDamage(battle, request, target, rules),
        rules,
        0,
        random,
        0,
        undefined,
        { sourceAbilityId: "star-talent.9672" as AbilityId },
      );
    }
    const reflectSource = battle.findUnit(request.sourceId);
    if (mirrorFlower.randomEnemyTarget) {
      // Manwu chixiao (level-120 page), per the jinghuayuan caster's node: +1 reflection target but 70% damage, always reflects to the caster, 160% damage.
      const caster = mirrorFlower.sourceSkillId?.endsWith("_threaded_fate") ? battle.findUnit(mirrorFlower.sourceId) : undefined;
      const reflectBps = caster === undefined ? mirrorFlower.reflectBps
        : hasSealStarSkill(caster, 9646) ? 7_000 : hasSealStarSkill(caster, 9648) ? 16_000 : mirrorFlower.reflectBps;
      const candidates = caster !== undefined && hasSealStarSkill(caster, 9647)
        ? reflectSource === undefined ? [] : [reflectSource]
        : battle.unitsOn(oppositeSide(target.side)).filter(unit => canSelectEnemy(target, unit));
      for (let index = 0; index < (caster !== undefined && hasSealStarSkill(caster, 9646) ? 2 : 1) && candidates.length > 0; index += 1) {
        const picked = candidates.splice(Math.min(candidates.length - 1, Math.floor(readRoll(random, {
          round: battle.round,
          actionId: request.actionId,
          sourceId: request.sourceId,
          targetId: target.id,
          checkId: "set-mirror-flower-target",
          damageKind: request.damageKind,
          ...(index === 0 ? {} : { hitIndex: index }),
        }) * candidates.length / BASIS_POINTS)), 1)[0]!;
        if (!picked.isTargetable() || !target.isActive()) continue;
        applyDamage(battle, collector, {
          ...request,
          targetId: picked.id,
          // Sect spells compute damage by skill formula and ignore basePower, so the reflection ratio can only multiply the damage multiplier.
          damageMultiplierBps: Math.floor((request.damageMultiplierBps ?? BASIS_POINTS) * reflectBps / BASIS_POINTS),
          trigger: "thorn-ward",
          recordSpellMark: false,
        }, random, rules);
      }
    } else if (reflectSource?.isTargetable() && target.isActive()) {
      // The caster's own spell returns: its attack, skill and element stay, only the target changes.
      applyDamage(battle, collector, {
        ...request,
        targetId: reflectSource.id,
        damageMultiplierBps: Math.floor((request.damageMultiplierBps ?? BASIS_POINTS) * mirrorFlower.reflectBps / BASIS_POINTS),
        trigger: "thorn-ward",
        recordSpellMark: false,
      }, random, rules);
    }
    return null;
  }

  const sourceAbilityForImmunity = request.abilityId === undefined ? undefined : getAbility(request.abilityId);
  const sourceForImmunity = battle.findUnit(request.sourceId);
  // Kongchan only blocks enemy spells; spell immunity from other sources keeps the generic status semantics.
  const magicImmune = target.hasStatus("lotusSanctuary") || target.statuses.some((status) => (
    status.statusId === "magicImmune"
      && (!status.enemyOnly || sourceForImmunity?.side !== target.side)
      && (!isEmptyCicada(status.sourceSkillId)
        || sourceForImmunity?.side !== target.side)
  ));
  if (request.damageKind === "magic" && !bypassMagicMitigation && magicImmune) {
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: "magic-immune",
    });
    const emptyCicadaTalentId = [8854, 8867].find((nativeTalentId) => (
      hasSealNativeStarTalent(target, nativeTalentId)
    ));
    if (emptyCicadaTalentId !== undefined && target.isActive() && target.statuses.some(status =>
      status.statusId === "magicImmune" && isEmptyCicada(status.sourceSkillId))) {
      // The immune spell damage is computed from both units' stats, and 30% of it converts into HP.
      applyHeal(
        battle,
        collector,
        request.actionId ?? "round-end",
        target.id,
        target,
        Math.max(1, Math.floor(preventedMagicDamage(battle, request, target, rules) * 3_000 / BASIS_POINTS)),
        rules,
        0,
        random,
        0,
        undefined,
        { sourceAbilityId: `star-talent.${emptyCicadaTalentId}` as AbilityId },
      );
    }
    return null;
  }

  // Kongchan's rage ability scope uses the existing catalog's targetSide to express "attack or curse": it only blocks enemy rage abilities aimed at enemies;
  // rageImmune from other sources keeps the existing generic blocking.
  const enemyRageAttackOrCurse = sourceForImmunity?.side !== target.side
    && sourceAbilityForImmunity?.tags.includes("rage") === true
    && sourceAbilityForImmunity.targetSide === "enemy";
  const rageImmune = target.statuses.some((status) => (
    status.statusId === "rageImmune"
      && (!isEmptyCicada(status.sourceSkillId) || enemyRageAttackOrCurse)
  ));
  if (!bypassMagicMitigation && rageImmune && sourceAbilityForImmunity?.tags.includes("rage")) {
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: "rage-immune",
    });
    return null;
  }

  const spellGuard = request.damageKind === "magic"
    && battle.findUnit(request.sourceId)?.side !== target.side
    && !bypassMagicMitigation
    ? target.statuses.find((status): status is Extract<StatusInstance, { statusId: "spellGuard" }> => (
        status.statusId === "spellGuard"
      ))
    : undefined;
  if (spellGuard !== undefined && spellGuard.chanceBps > 0) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "equipment.spell-guard",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    const success = rollBps < spellGuard.chanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "equipment.spell-guard",
      probabilityBps: spellGuard.chanceBps,
      rollBps,
      success,
    });
    if (success) {
      collector.emit({
        type: "DamagePrevented",
        trigger: request.trigger, hitIndex: request.hitIndex,
        actionId: request.actionId,
        sourceId: request.sourceId,
        targetId: target.id,
        damageKind: request.damageKind,
        reason: "magic-immune",
      });
      return null;
    }
  }

  // When damage over time resolves, the caster may already have left the field (for example last wave's monster after a zhenmo wave change).
  // Unit ids are global and leaving should not affect resolution: continue with an empty shell of the same id, so damage still applies but without source bonuses.
  const source = battle.findUnit(request.sourceId) ?? departedSourceUnit(request.sourceId, target.side, battle.mode);
  const schoolSpell = request.damageKind === "magic" && !!sourceAbilityForImmunity?.sectId;
  if (request.damageKind === "magic" && source.hasStatus("flameHeart")) request = {...request,element:undefined};
  const fiendSpell = schoolSpell && source.hasStatus("fiendForm");
  const jade = request.damageKind === "physical" && target.kind !== "hero" ? buffValues(source, "clearJade", 11001) : undefined;
  const treasureRoll = (unit: BattleUnit, chance: number) => rollSummonChance(battle, collector, random, request.actionId,
    unit.id, target.id, "sect-status", chance, request.hitIndex);
  const fireWard = target.hasStatus("elementFireWard");
  const earthWard = target.hasStatus("elementEarthWard");
  if (request.damageKind === "magic" && !request.bypassMagicMitigation && (
      fireWard && (request.element === "fire" || request.element === "thunder")
      || earthWard && (request.element === "water" || request.element === "earth"))
      && rollSummonChance(battle,collector,random,request.actionId,source.id,target.id,"sect-status",3000,request.hitIndex)) {
    collector.emit({type:"DamagePrevented",actionId:request.actionId,sourceId:source.id,targetId:target.id,
      damageKind:request.damageKind,reason:"magic-immune"});
    return null;
  }
  const sourceState = source.toState();
  const targetState = target.toState();
  const starDirectAttack = request.damageKind === "physical" || request.damageKind === "magic";
  const sourceAllies = battle.unitsOn(source.side);
  const starInput = {
    actor: sourceState,
    target: targetState,
    abilityId: starDirectAttack ? request.abilityId ?? "" : "",
    ability: starDirectAttack ? starAbility : undefined,
    equipmentPassiveIds: sourceState.kind === "hero" ? sourceState.equipmentPassiveIds : undefined,
    isMonsterBattle: battle.mode === "pve",
    actorSpeed: source.effectiveStats().speed,
    ownSummonActive: battle.unitsOn(source.side).some(unit => unit.kind === "summon" && unit.summonOwnerId === source.id && unit.isActive()),
    actorIsGhostPet: source.kind === "summon" && isGhostCreature(source),
    targetHasLifeSiphon: target.hasStatus("lifeSiphon"),
    isActionDamage: request.actionId !== undefined,
    skyHuntDefeatStacks: source.starTalentBattle.wanshouSkyHuntDefeatStacks ?? 0,
    tianweiThunderStrikeUseCount: source.starTalentBattle.tiangongThunderStrikeUseCount ?? 0,
    tianweiThunderStrikeDamageStacks: (source.starTalentBattle.tiangongThunderStrikeDamageUntilRound ?? 0) >= battle.round
      ? source.starTalentBattle.tiangongThunderStrikeDamageStacks ?? 0 : 0,
    tianweiThunderSpellComboCooldownUntilRound: source.starTalentBattle.tiangongThunderSpellComboCooldownUntilRound,
    tianweiRageThunderSlashDamageStacks: source.starTalentBattle.tiangongRageThunderSlashDamageStacks ?? 0,
    roundNumber: battle.round,
    targetHasActed: collector.events.some(event => event.type === "ActionStarted" && event.actorId === target.id),
    targetCount: request.targetCount ?? 1,
    friendlyOutputSectCount: friendlyOutputSectCountFor(battle, source.side),
    enemyHeroDownedAtRoundStart: [...battle.roundStartDownedHeroSides].some(side => side !== source.side),
    roll: (checkId: string, probabilityBps: number) => {
      if (checkId.endsWith(".pet-priority")) {
        return collector.events.some(event => event.type === "ChanceRolled" && event.actionId === request.actionId
          && event.sourceId === source.id && event.checkId === checkId && event.success);
      }
      const nativeCheckId = checkId as `star-talent.${string}`;
      const rollBps = readRoll(random, {
        round: battle.round, actionId: request.actionId, sourceId: source.id,
        targetId: target.id, checkId: nativeCheckId, hitIndex: request.hitIndex,
      });
      const success = rollBps < probabilityBps;
      collector.emit({ type: "ChanceRolled", actionId: request.actionId,
        sourceId: source.id, targetId: target.id, checkId: nativeCheckId,
        probabilityBps, rollBps, success });
      return success;
    },
  };
  const sourceStarTalent = evaluateStarTalentPhysical(starInput);
  const magicStarInput = {
    ...starInput,
    roundNumber: battle.round,
    isPrimaryTarget: request.isPrimaryTarget ?? request.hitIndex === undefined,
    targetHasFlameSoul: target.statuses.some(status => status.statusId === "flameSoul" && status.sourceId === source.id),
    flameSoulStacks: target.statuses.find((status): status is Extract<StatusInstance, { statusId: "thunderSoul" | "flameSoul" }> => status.statusId === "flameSoul" && status.sourceId === source.id)?.stacks ?? 0,
    windLightningTianhuoUsesThisBattle: source.starTalentBattle.windLightningTianhuoUsesThisBattle ?? 0,
    windLightningTianhuoDamageStacks: (source.starTalentBattle.windLightningTianhuoDamageUntilRound ?? 0) >= battle.round
      ? source.starTalentBattle.windLightningTianhuoDamageStacks ?? 0 : 0,
    actorHasWindLightningState: source.starTalentBattle.windLightningStateActive === true,
    friendlyWindLightningPathMemberCount: countHeroesOnPath(battle, source.side, "lingxiao_tiangong", "wind_lightning"),
    actorHasDragonHeart: (source.starTalentBattle.dragonHeartUntilRound ?? 0) >= battle.round,
    actorHasPaintDragonEye: (source.starTalentBattle.paintDragonEyeUntilRound ?? 0) >= battle.round,
    dragonAbyssTalentAttackBonusFlat: source.starTalentBattle.dragonAbyssTalentAttackBonusFlat ?? 0,
    dragonAbyssStackCountThisRound: source.starTalentBattle.dragonTidalStarTalentStacks ?? 0,
    donghaiStarPowerTriggerCount: source.starTalentBattle.donghaiStarPowerTriggerCount ?? 0,
    donghaiTidalPierceDamageStacks: source.starTalentBattle.donghaiTidalPierceDamageStacks ?? 0,
    donghaiThunderHammerStarTriggerUsesRemaining: source.starTalentBattle.donghaiThunderHammerStarTriggerUsesRemaining ?? 0,
    mowangGroupNonCriticalStacks: source.starTalentBattle.mowangGroupNonCriticalStacks ?? 0,
    mowangPoisonKillDamageStacks: source.starTalentBattle.mowangPoisonKillDamageStacks ?? 0,
    starTalentTriggered: request.actionId !== undefined && actionTriggeredStarTalent(collector, request.actionId, source.id),
    friendlyDonghaiPathMemberCount: countHeroesOnPath(battle, source.side, "donghai_longgong", sourceState.pathId),
    friendlyDonghaiMemberCount: battle.unitsOn(source.side).filter(unit => unit instanceof HeroUnit && unit.sectId === "donghai_longgong").length,
    friendlyMowangPathMemberCount: countHeroesOnPath(battle, source.side, "mowang_shan", sourceState.pathId),
    enemyMagicPoisonUnitCount: hasMagicStarTalent(source, 9485, 9434)
      ? battle.unitsOn(target.side).filter(unit => unit.isActive() && unit.statuses.some(status => status.statusId === "poison" && status.poisonKind === "magic")).length : 0,
    targetHasBeneficialStatus: target.statuses.some(status => statusIsPositive(status)),
    targetWasRevivedThisRound: collector.events.some(event => (event.type === "HeroRevived" || event.type === "NascentSpiritRevived"
      || event.type === "SummonRevived" || event.type === "SummonDivineRevived") && event.targetId === target.id),
    roll: (checkId: string, probabilityBps: number) => (checkId.endsWith(".damage") || checkId.endsWith(".double-damage"))
      ? starInput.roll(checkId, probabilityBps) : false,
    starTalent9169Triggered: request.actionId !== undefined && collector.events.some(event => (
      event.type === "ChanceRolled"
        && event.actionId === request.actionId
        && event.sourceId === source.id
        && event.checkId === "star-talent.9169.star-trigger"
        && event.success
    )),
    starTalent9163ComboTriggered: request.actionId !== undefined && collector.events.some(event => (
      event.type === "ChanceRolled"
        && event.actionId === request.actionId
        && event.sourceId === source.id
        && event.checkId === "star-talent.9163.spell-combo"
        && event.success
    )),
  };
  const sourceMagicStarTalent = evaluateStarTalentMagic(magicStarInput);
  if (request.actionId !== undefined && request.damageKind === "magic" && hasMagicStarTalent(source, 11910, 9497, 11900, 11903)
    && target.statuses.some(status => status.statusId === "poison" && status.poisonKind === "magic")) {
    const recorded = source.starTalentBattle.mowangPoisonedHits;
    source.starTalentBattle.mowangPoisonedHits = { actionId: request.actionId,
      targetIds: [...(recorded?.actionId === request.actionId ? recorded.targetIds : []), target.id] };
  }
  const sourceLingyueTalent = evaluateStarTalentLingyue({
    actor: sourceState,
    talentIds: sourceState.starTalentIds,
    pageId: sourceState.starTalentPageId,
    abilityId: request.abilityId ?? "",
    ability: starAbility,
    state: lingyueActionStateView(lingyueBattleStateOf(source), request.actionId, request.abilityId),
    target: targetState,
    isMonsterBattle: battle.mode === "pve",
    roundNumber: battle.round,
    friendlyOutputSectCount: friendlyOutputSectCountFor(battle, source.side),
    starBurstActive: source.activeStarBurst(battle.round)?.startsWith("lingyue/") === true,
  });
  const targetStarTalent = evaluateStarTalentPhysical({
    actor: targetState, abilityId: "",
    isMonsterBattle: battle.mode === "pve",
  });
  const targetMagicStarTalent = evaluateStarTalentMagic({ actor: targetState, abilityId: "" });
  const targetLifeBreathCount = battle.unitsOn(target.side).filter(unit => unit.hasStatus("lifeBreath")).length;
  const targetSealStarTalent = evaluateStarTalentSeal({ actor: targetState, abilityId: "",
    friendlyLifeBreathCount: targetLifeBreathCount,
    actorHasCelestialBarrier: target.hasStatus("setCelestialBarrier"),
    atBattleStart: battle.round === 1 });
  const sourceSealStarTalent = evaluateStarTalentSeal({
    actor: sourceState,
    target: targetState,
    abilityId: request.abilityId ?? "",
    ability: starAbility,
    isMonsterBattle: battle.mode === "pve",
    abilityIsQixingCurseSpell: request.isQixingCurseSpell === true,
    abilityIsTianDaoOrGuShen: request.abilityId === "sect_wuming_gu_wind_guard_wind_cut"
      || request.abilityId === "sect_wuming_gu_wind_guard_harvest"
      || request.abilityId === "sect_wuming_gu_soul_harvest_harvest"
      || request.abilityId === "sect_wuming_gu_soul_harvest_falling_edge",
    hasStarHarvestShield: source.statuses.some((status) => (
      status.statusId === "shield"
        && status.sourceSkillId !== undefined && STAR_HARVEST_SHIELD_SOURCE_IDS.includes(status.sourceSkillId)
    )),
    friendlyOutputSectCount: friendlyOutputSectCountFor(battle, source.side),
    abilityIsShenxiaoLeiFa: request.abilityId === "sect_qixing_fangcun_curse_script_star_bolt",
    isPassiveDamage: damageOriginOf(request) === "passive",
    abilityIsTaiyiShenLei: request.abilityId === "sect_qixing_fangcun_curse_script_dream_dominion",
    carriesPiaoMiao: source.hasStatus("firstAttackImmune"),
    targetHasFangcunMark: target.statuses.some((status) => isFangcunSpellMarkFrom(status, source.id)),
    targetFangcunMarkCount: target.statuses.filter((status) => isFangcunSpellMarkFrom(status, source.id))
      .reduce((count, status) => count + (status.stacks ?? 1), 0),
  });

  // The base status 462 of yuezhou qixi is put into a dedicated status by the current skill.
  const moonStrikeStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "lingyueMoonStrike" }> => (
    status.statusId === "lingyueMoonStrike"
  ));
  const moonStrikeCriticalChanceBps = moonStrikeStatus?.criticalChanceBonusBps ?? 0;
  const moonStrikeCriticalDamageBps = moonStrikeStatus?.criticalDamageBonusBps ?? 0;
  const moonStrikePhysicalDamageBonusBps = moonStrikeStatus?.physicalDamageBonusBps ?? 0;
  // The second 5% of ambush applies only while the attacker is stealthed.
  const moonStrikeAmbushDamageBonusBps = source.hasStatus("stealthed") ? moonStrikeStatus?.ambushDamageBonusBps ?? 0 : 0;
  const baiJieStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "lingyueBaiJie" }> => (
    status.statusId === "lingyueBaiJie"
  ));
  const foxHeartStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "lingyueFoxHeart" }> => (
    status.statusId === "lingyueFoxHeart"
  ));
  const targetVoidGuardStatus = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "lingyueVoidGuard" }> => (
    status.statusId === "lingyueVoidGuard"
  ));
  const sourceVoidGuardStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "lingyueVoidGuard" }> => (
    status.statusId === "lingyueVoidGuard"
  ));
  const targetLingyueProtection = target.hasStatus("lingyueProtection");
  const targetMoonChainStatus = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "lingyueMoonChain" }> => (
    status.statusId === "lingyueMoonChain"
  ));
  const targetShieldGuardStatus = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "lingyueShieldGuard" }> => (
    status.statusId === "lingyueShieldGuard"
  ));
  const sourceShieldGuardStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "lingyueShieldGuard" }> => (
    status.statusId === "lingyueShieldGuard"
  ));
  const moonGuardTargetCriticalImmune = target.statuses.some(status => (
    status.statusId === "damageReduction" && status.targetCannotBeCritical === true
  ));
  const sourceSupportStarTalent = evaluateStarTalentSupport({ ...starInput, allies: sourceAllies,
    targetCurrentHpBps: Math.floor(target.hp * BASIS_POINTS / Math.max(1, target.baseStats.maxHp)),
    isNight: (source.entryTime ?? battle.time).isNight, isPlayerBattle: battle.mode === "pvp",
    abilityCategory: starAbility?.soulFormula ? "soulFormula" : "sect" });
  // The zidian 1 node belongs to the hero's school, but the actual damage comes from its ghost pet; only this one
  // explicit node is carried in from the pet owner's snapshot, instead of extending the whole set of hero support nodes to the pet.
  const mingwangGhostPetOwner = sourceState.kind === "summon" && sourceState.summonOwnerId !== undefined
    ? battle.findUnit(sourceState.summonOwnerId)
    : undefined;
  const mingwangGhostPetDamageBonusBps = mingwangGhostPetOwner !== undefined
    && mingwangGhostPetOwner.id !== source.id
    && isGhostCreature(source)
    && target.hasStatus("lifeSiphon")
    && request.actionId !== undefined
    && hasSupportStarTalentSkill(mingwangGhostPetOwner, 9525)
    ? 1_500
    : 0;
  const companionOwner = source.kind === "summon" ? battle.units.find(unit => source.id.startsWith(`${unit.id}-underworld-companion-`)) : undefined;
  const companionDamageBonusBps = companionOwner === undefined ? 0 : evaluateStarTalentSupport({
    actor: companionOwner.toState(), target: targetState, abilityId: request.abilityId ?? "",
    twoUnderworldCompanions: battle.units.filter(unit => unit.isActive()
      && unit.id.startsWith(`${companionOwner.id}-underworld-companion-`)).length >= 2,
  }).stats.damageBonusBps;
  const targetSupportStarTalent = evaluateStarTalentSupport({ actor: targetState,
    talentIds: targetState.starTalentIds,
    pageId: targetState.starTalentPageId,
    target: targetState,
    abilityId: "",
    allies: battle.unitsOn(target.side),
    targetHasTaunt: source.statuses.some(status => status.statusId === "taunted" && status.sourceId === target.id),
    isSingleTargetAction: isExplicitSingleTargetAttack,
    roundNumber: battle.round,
    isMonsterBattle: battle.mode === "pve",
    isPlayerBattle: battle.mode === "pvp",
    isNight: (target.entryTime ?? battle.time).isNight,
    targetCurrentHpBps: Math.floor(target.hp * BASIS_POINTS / Math.max(1, target.baseStats.maxHp)),
  });
  const sourceCombatProfile = getSect(sourceState.sectId)?.combatProfile;
  const mowangWillStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "mowangWill" }> => (
    status.statusId === "mowangWill"
  ));
  const beastRageStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "beastRage" }> => (
    status.statusId === "beastRage"
  ));
  const petCommandStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "petCommand" }> => (
    status.statusId === "petCommand"
  ));
  // Physical damage bonus, crit, and damage reduction from yinzhen zhike (11121) and jingang yinu (11112); neither stacks with the original qielan or luohan.
  const sourceWuliangPower = source.statuses.reduce((sum, status) => sum + (status.physicalPowerBps ?? 0), 0);
  const targetCupGuard = target.statuses.find(status => status.statusId === "poisonedCup")?.damageReductionBps ?? 0;
  const targetWuliangGuard = target.statuses.reduce((sum, status) => sum
    + (status.statusId === "poisonedCup" || status.statusId === "vajraWrath" ? status.damageReductionBps ?? 0 : 0), 0);
  const danceFormationStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "danceFormation" }> => (
    status.statusId === "danceFormation"
  ));
  const boneFlameStatus = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "boneFlame" }> => (
    status.statusId === "boneFlame"
  ));
  const targetMowangWillStatus = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "mowangWill" }> => (
    status.statusId === "mowangWill"
  ));
  const targetBeastRageStatus = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "beastRage" }> => (
    status.statusId === "beastRage"
  ));
  const tauntGuardStatus = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "tauntGuard" }> => (
    status.statusId === "tauntGuard"
  ));
  const isAttackingTauntGuardSource = source.statuses.some((status) => (
    status.statusId === "taunted" && status.sourceId === target.id
  ));
  const rawSourceStats = request.sourceStatsSnapshot ?? source.effectiveStats();
  const copiedDouturnAbility = source.starTalentBattle.wumingStarShiftCopiedAbility;
  const hasCopiedDouturnAbility = copiedDouturnAbility !== undefined
    && copiedDouturnAbility.abilityId === request.abilityId
    && copiedDouturnAbility.untilRound >= battle.round;
  const baseSourceStats = hasCopiedDouturnAbility
    ? {
        ...rawSourceStats,
        physicalAttack: copiedDouturnAbility.physicalAttack,
        magicAttack: copiedDouturnAbility.spiritualPower,
      }
    : rawSourceStats;
  const sourceStats = baseSourceStats;
  const targetStats = target.effectiveStats();
  const sourceSummonRuneEffects: SummonRuneEffects | undefined = source.kind === "summon"
    ? decodeSummonRuneEffects(sourceStats)
    : undefined;
  const targetSummonRuneEffects: SummonRuneEffects | undefined = target.kind === "summon"
    ? decodeSummonRuneEffects(targetStats)
    : undefined;
  const damageTags = [...(request.damageTags ?? [])];
  const isPoison = request.damageKind === "poison";
  const isDirect = request.damageKind === "direct";
  const isItemDamage = request.abilityId === "useItem";
  const isMitigated = !isPoison && !isDirect;
  if (isMitigated && source.hasStatus("soulErasure") && !damageTags.includes("revive-ignored")) {
    damageTags.push("revive-ignored");
  }
  const swordIntentAbnormalDamageBonusBps = request.actionId !== undefined
    && isMitigated
    && source.isActive()
    && sourceState.sectId === "zhenyuan_wuzhuang"
    && sourceState.pathId === "sword_intent"
    ? Math.min(
        BASIS_POINTS,
        source.statuses.filter((status) => statusIsNegative(status)).length
          * (sourceCombatProfile?.swordIntentAbnormalDamagePerStatusBps ?? 0),
      )
    : 0;
  const tianmoStealthDamageBonusBps = request.isTianmoShadowStrikeSkill
    && isMitigated
    && source.isActive()
    && source.hasStatus("stealthed")
    && sourceState.sectId === "tianmo_li"
    && sourceState.pathId === "shadow_strike"
    ? sourceCombatProfile?.tianmoStealthDamageBonusBps ?? 0
    : 0;
  const qixingCurseDamageBonusBps = request.isQixingCurseSpell
    && request.damageKind === "magic"
    && isMitigated
    && source.isActive()
    && sourceState.sectId === "qixing_fangcun"
    && sourceState.pathId === "curse_script"
    ? sourceCombatProfile?.qixingCurseDamageBonusBps ?? 0
    : 0;

  const sourcePassives = equipmentPassivesOf(source);
  const targetPassives = equipmentPassivesOf(target);
  // Base attack of an active action (excluding damage over time, counters, and follow-ups), used by other battle rules.
  const isAttack = request.actionId !== undefined
    && request.trigger === undefined
    && (request.damageKind === "physical" || request.damageKind === "magic");
  if (source.side !== target.side && isMitigated && target.hasSummonSkill("mhxy-super-parry") && !target.superBooks.parrySpent) {
    target.superBooks.parrySpent = true;
    collector.emit({ type: "DamageEvaded", actionId: request.actionId, sourceId: source.id, targetId: target.id,
      damageKind: request.damageKind, trigger: request.trigger, hitIndex: request.hitIndex, probabilityBps: BASIS_POINTS });
    return null;
  }
  if (source.side !== target.side && isMitigated && target.hasSummonSkill("mhxy-super-luck")
    && rollSummonChance(battle, collector, random, request.actionId, source.id, target.id, "summon.super-luck", 500, request.hitIndex)) {
    collector.emit({ type: "DamageEvaded", actionId: request.actionId, sourceId: source.id, targetId: target.id,
      damageKind: request.damageKind, trigger: request.trigger, hitIndex: request.hitIndex, probabilityBps: 500 });
    return null;
  }
  if (isAttack && resolveRiposte(battle, collector, request, source, target, random, rules)) return null;
  const bookAttack = isAttack || request.trigger === "azure-luan" || request.trigger === "combo" || request.trigger === "magic-combo"
    || request.trigger === "pursuit" || request.trigger === "puppet-chase";
  // Xuhu / protection only forbid picking the unit as the selected target of a single-target active attack; area attacks, damage over time, and
  // ally effects still resolve by the original target list. Single-target cannot be judged from the actual hit count, or an area attack with only
  // one surviving target would be mistaken for a single-target pick.
  if (isAttack && source.side !== target.side
    && isExplicitSingleTargetAttack
    && (targetVoidGuardStatus !== undefined || targetLingyueProtection)) {
    collector.emit({
      type: "DamagePrevented",
      trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      damageKind: request.damageKind,
      reason: targetVoidGuardStatus !== undefined ? "void-guard" : "lingyue-protection",
    });
    return null;
  }
  // Rune attack effects only consider enemy physical, magic, or fixed direct damage actively dealt by a summon.
  // No trigger means a normal attack; the triggers below are follow-up or counter segments of a real attack chain.
  // Non-attack direct segments such as binding, life-saving transfer, self-damage, reflected damage, poison, healing reversal, and fate damage are explicitly excluded.
  const isSummonRuneAttack = source.kind === "summon"
    && source.side !== target.side
    && source.isActive()
    && request.actionId !== undefined
    && (request.trigger === undefined
      || request.trigger?.startsWith("taming-") === true
      || request.trigger === "combo"
      || request.trigger === "magic-combo"
      || request.trigger === "puppet-chase"
      || request.trigger === "pursuit"
      || request.trigger === "azure-luan"
      || request.trigger === "first-strike"
      || request.trigger === "flame-slash"
      || request.trigger === "distant-strike"
      || request.trigger === "execute"
      || request.trigger === "equipment-follow-up"
      || request.trigger === "equipment-splash"
      || request.trigger === "guaxiang-chase"
      || request.trigger === "counterattack"
      || request.trigger === "magic-counterattack")
    && (request.damageKind === "physical" || request.damageKind === "magic" || request.damageKind === "direct");
  let cloudPierceIgnoresReduction = false;
  // Night combat and advanced bravery: combat ability is not weakened at night.
  const sourceTime = timeFor(source, battle.time);
  const targetTime = timeFor(target, battle.time);
  // Anxi chixiao 2: physical damage result, hit rate, and dodge rate are not lowered at night.
  const ignoresNightPhysical = (unit: BattleUnit) => hasNativeStarTalent(unit, 8888) || hasNativeStarTalent(unit, 8831);
  const sourcePhysicalTime = sourceTime.isNight && ignoresNightPhysical(source) ? { ...sourceTime, isNight: false } : sourceTime;
  const targetDodgeTime = targetTime.isNight && ignoresNightPhysical(target) ? { ...targetTime, isNight: false } : targetTime;
  // Physical dodge is first converted from both units' hit and dodge values (skills carry a hidden hit value by the attacker's level), then adjusted by percentage bonuses; spells still use the odds curve of opposing bonuses.
  const phantomDodge = target.hasSummonSkill("phantom-entry") && isHidden(target) ? 1_000 : 0;
  const evasionChanceBps = request.alwaysHits === true ? 0
    : request.damageKind === "physical"
    ? calculatePhysicalDodgeChanceBps(
        physicalHitAt(sourceStats, source.level, sourcePhysicalTime)
          + (request.abilityId !== undefined && request.abilityId !== "basicAttack" ? skillPhysicalHitBonus(source.level, request.skillHitPerLevel) : 0),
        Math.floor(physicalDodgeAt(targetStats, target.level, targetDodgeTime)
          * (100 + (target.hasSummonSkill("mhxy-super-perception") ? 10 : 0)
            + ((target.entryTime ?? battle.time).isNight && target.hasSummonSkill("mhxy-super-night-combat") ? 20 : 0)) / 100),
        (sourceStats.physicalHitRateBps ?? BASIS_POINTS) - BASIS_POINTS
          + (sourcePassives.hitRateBonusBps ?? 0)
          + (request.hitRateBonusBps ?? 0)
          + sourceStarTalent.damage.hitRateBonusBps + sourceStarTalent.stats.physicalHitRateBonusBps
          + sourceSupportStarTalent.stats.physicalHitRateBonusBps,
        (targetStats.physicalDodgeRateBps ?? 0) + phantomDodge
          + (target.activeStarBurst(battle.round) === "mowang_shan/eruption" ? ERUPTION_STAR_BURST_BONUS_BPS : 0)
          + (targetPassives.dodgeRateBonusBps ?? 0)
          + targetStarTalent.stats.physicalDodgeRateBonusBps + (target.hasStatus("flameHeart") ? 0 : targetMagicStarTalent.stats.physicalDodgeRateBonusBps)
          + targetSealStarTalent.stats.physicalDodgeRateBonusBps
          + fortuneDodgeBonusBps(target.baseStats.fortune),
      )
    : request.damageKind === "magic" ? calculateDodgeChanceBps(
        (sourceStats.magicHitRateBps ?? BASIS_POINTS) - BASIS_POINTS + (sourcePassives.hitRateBonusBps ?? 0)
          + sourceMagicStarTalent.stats.magicHitRateBonusBps,
        (targetStats.magicDodgeRateBps ?? 0) + phantomDodge + (targetPassives.dodgeRateBonusBps ?? 0)
          + targetStarTalent.stats.skillDodgeRateBonusBps
          + (target.hasStatus("flameHeart") ? 0 : targetMagicStarTalent.stats.skillDodgeRateBonusBps) + targetSealStarTalent.stats.skillDodgeRateBonusBps
          + (target.teamModifiers?.skillDodgeRateBps ?? 0),
      ) : 0;
  if (evasionChanceBps > 0) {
    const evasionRollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: request.targetId,
      checkId: request.damageKind === "magic" ? "spell-evasion" : "physical-evasion",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    const evaded = evasionRollBps < evasionChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: request.targetId,
      checkId: request.damageKind === "magic" ? "spell-evasion" : "physical-evasion",
      probabilityBps: evasionChanceBps,
      hitIndex: request.hitIndex,
      rollBps: evasionRollBps,
      success: evaded,
    });
    if (evaded) {
      collector.emit({
        type: "DamageEvaded",
        trigger: request.trigger, hitIndex: request.hitIndex,
        actionId: request.actionId,
        sourceId: request.sourceId,
        targetId: request.targetId,
        damageKind: request.damageKind,
        probabilityBps: evasionChanceBps,
      });
      if (characterOf(target) === "li-xiaoyao") {
        gainRage(collector, target, request.sourceId, XIAOYAO_DODGE_RAGE);
      }
      const defending = collector.events.some(event => event.type === "ActionStarted"
        && event.actorId === target.id && event.abilityId === "defend");
      if (request.damageKind === "physical"
        && (isAttack || ["combo", "pursuit", "azure-luan", "taming-chain", "taming-victory"].includes(request.trigger ?? ""))
        && target.isActive() && source.isTargetable()
        && !hasSneakAttack(source) && !hasTianceAmbush(source) && hasTaming(target, "counter")
        && rollSummonChance(battle, collector, random, request.actionId, target.id, source.id, "taming.counter", defending ? 1_000 : 4_000)) {
        applyTamingStrike(battle, collector, request.actionId, target, source, "taming-counter", random, rules);
      }
      return null;
    }
  }

  if (isAttack && request.abilityId === "set_cloud_pierce" && request.damageKind === "physical") {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "set-cloud-pierce",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    cloudPierceIgnoresReduction = rollBps < SET_CLOUD_PIERCE_CHANCE_BPS;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "set-cloud-pierce",
      probabilityBps: SET_CLOUD_PIERCE_CHANCE_BPS,
      rollBps,
      success: cloudPierceIgnoresReduction,
      ...(request.hitIndex === undefined ? {} : { hitIndex: request.hitIndex }),
    });
  }

  // Advanced shield qi: triggers at 35% when attacked (halved when attacked by a hero) and lasts until round end.
  if (
    isAttack
    && source.side !== target.side
    && summonSkillTier(target, "shield-qi") > 0
    && !target.hasStatus("shieldQi")
    && rollSummonChance(
      battle,
      collector,
      random,
      request.actionId,
      target.id,
      target.id,
      "summon.shield-qi",
      summonSkillValue(target, "shield-qi", 3_000, 3_500) / (source.kind === "hero" ? 2 : 1),
    )
  ) {
    refreshSummonStatus(collector, request.actionId ?? "round-end", target, "shieldQi", 1);
  }

  // Set damage boosts from different skills coexist (such as kuanghua qiangxi and qianjishang) and all add up.
  const setDamageBoosts = source.statuses.filter(
    (status): status is Extract<StatusInstance, { statusId: "setDamageBoost" }> => (
      status.statusId === "setDamageBoost"
        && (status.damageKind === undefined || status.damageKind === request.damageKind)
    ),
  );
  const setCriticalBoost = request.damageKind === "physical" || request.damageKind === "magic"
    ? source.statuses.find((status): status is Extract<StatusInstance, { statusId: "setCriticalBoost" }> => (
      status.statusId === "setCriticalBoost"))
    : undefined;
  const setDamageBonusBps = setDamageBoosts.reduce((sum, status) => sum + status.damageBonusBps, 0);
  const setCriticalChanceBonusBps = setDamageBoosts.reduce((sum, status) => sum + status.criticalChanceBonusBps, 0)
    + (setCriticalBoost?.criticalChanceBonusBps ?? 0);
  // Qingming of qianzhushou and mihuanshu explicitly lets fixed damage crit in monster battles; other fixed damage keeps the original check.
  const lingyueFixedCriticalBps = request.damageKind === "direct"
    ? sourceLingyueTalent.fixedCriticalChanceBonusBps
    : 0;
  const pveFixedStarCriticalBps = battle.mode === "pve" && request.damageKind === "direct" && (
    (request.abilityId?.endsWith("_venom_thread") === true
      && [9651, 9664, 9690, 12103].some(id => hasSealNativeStarTalent(source, id)))
    || (request.abilityId === "sect_zhenyuan_wuzhuang_heavenly_seal_illusion_spell"
      && [9289, 11702].some(id => hasSealNativeStarTalent(source, id)))
    || (request.abilityId === "sect_tianmo_li_swift_seal_thousand_needles" && hasSealStarSkill(source, 8800))
    || (request.abilityId === "sect_lingxiao_tiangong_exorcist_seal_exorcist_thunder" && hasSealStarSkill(source, 8917))
  ) ? 2_000 : 0;
  // Shadow bind star power: with a usable hidden weapon in the backpack, hidden weapon skills and hidden weapon items deal more damage and have 5% crit chance.
  const hiddenWeaponStar = request.actionId !== undefined && request.trigger === undefined && hasSealStarSkill(source, 7401)
    && (request.abilityId === "useItem" || sourceAbilityForImmunity?.tags.includes("hidden-weapon") === true)
    && source.combatItemSlotsSnapshot?.some(slot => slot !== null && (slot.remainingUses ?? 0) > 0
      && getInventoryItem(slot.itemId).combatEffect?.kind === "hidden-weapon") === true;
  // Every unit has a built-in 5% physical crit: heroes already have it in their panel, other units get it here. A skill's crit chance multiplier multiplies the sum of all sources.
  const rawCriticalChanceBps = request.damageKind === "physical"
    ? clamp(Math.floor((
        (sourceStats.physicalCriticalChanceBps ?? 0) + setCriticalChanceBonusBps
          + (source.kind === "hero" ? 0 : HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS)
          + (request.criticalChanceBonusBps ?? 0)
          + sourceStarTalent.damage.criticalChanceBonusBps + sourceStarTalent.stats.physicalCriticalChanceBonusBps
          + sourceSealStarTalent.stats.physicalCriticalChanceBonusBps
          + sourceMagicStarTalent.stats.physicalCriticalChanceBonusBps
          + sourceWuliangPower
          + (isSummonRuneAttack && sourceSummonRuneEffects?.elementEffect?.element === "metal"
            ? sourceSummonRuneEffects.elementEffect.physicalCriticalChanceBps
            : 0)
          + (hiddenWeaponStar ? 500 : 0)
          + sourceLingyueTalent.physicalCriticalChanceBonusBps
          + (baiJieStatus?.criticalChanceBonusBps ?? 0)
          + (beastRageStatus?.criticalChanceBonusBps ?? 0)
          + Math.floor(source.rage / 10) * (traitOf(source).physicalCriticalPerTenRageBps ?? 0)
      ) * (request.criticalChanceMultiplierBps ?? BASIS_POINTS) / BASIS_POINTS),
        0,
        BASIS_POINTS,
      )
    : request.damageKind === "magic"
      ? clamp(
          (sourceStats.magicCriticalChanceBps ?? 0)
            // The sect's built-in spell crit adds to other sources such as equipment and leader traits instead of being overridden.
            + (sourceCombatProfile?.magicCriticalChanceBps ?? 0)
            + setCriticalChanceBonusBps
            + (request.criticalChanceBonusBps ?? 0)
            + sourceStarTalent.damage.criticalChanceBonusBps + sourceStarTalent.stats.magicCriticalChanceBonusBps
            + sourceSealStarTalent.stats.magicCriticalChanceBonusBps
            + sourceMagicStarTalent.damage.criticalChanceBonusBps + sourceMagicStarTalent.stats.magicCriticalChanceBonusBps
            + sourceSupportStarTalent.stats.magicCriticalChanceBonusBps
            // Blazing heart: with a spell crit skill, attacking a target under burning heart always spell-crits.
            + (request.abilityId === "summon_blazing_heart" && target.hasStatus("burningHeart")
              && summonSkillTier(source, "magic-critical") > 0 ? BASIS_POINTS : 0)
            + (battle.mode === "pve"
              && request.abilityId?.endsWith("_dream_dominion") === true
              && (hasSealNativeStarTalent(source, 8763) || hasSealNativeStarTalent(source, 8750))
              ? 2_000
              : 0)
            + (battle.mode === "pve"
              && request.abilityId?.endsWith("_venom_thread") === true
              && (hasSealNativeStarTalent(source, 9664)
                || hasSealNativeStarTalent(source, 9690)
                || hasSealNativeStarTalent(source, 12103))
              ? 2_000
              : 0)
            + sourceLingyueTalent.moonStrikeCriticalChanceBps
            + (baiJieStatus?.criticalChanceBonusBps ?? 0)
            + moonStrikeCriticalChanceBps
            + (request.isMowangSectSpell === true ? mowangWillStatus?.criticalChanceBonusBps ?? 0 : 0)
            + (source.activeStarBurst(battle.round) === "mowang_shan/eruption" ? ERUPTION_STAR_BURST_BONUS_BPS : 0),
          0,
          BASIS_POINTS,
        )
      // Baijie only raises physical and spell crit chance; poison, fixed damage, reflection, and self-damage do not benefit from baijie.
      : pveFixedStarCriticalBps + lingyueFixedCriticalBps + (hiddenWeaponStar ? 500 : 0)
        // Qingming: jingshi fanyin, huoshuilei lingjue, and xiuluo zhuihun are all fixed damage; their crit chance bonus in monster battles applies here.
        + (battle.mode === "pve" && request.damageKind === "direct" && request.trigger === undefined && request.abilityId !== undefined
          ? evaluateStarTalentSupport({ actor: sourceState, abilityId: request.abilityId, isMonsterBattle: true }).stats.magicCriticalChanceBonusBps
          : 0);
  // Lucky: cannot be critically hit.
  const criticalImmune = !sourceMagicStarTalent.damage.ignoreAllCriticalImmunity && (fireWard || earthWard || !sourceMagicStarTalent.damage.forceCriticalAgainstImmune
    && (summonSkillTier(target, "luck") > 0 && !target.hasSummonSkill("mhxy-super-luck") || target.hasStatus("rainAbundance")
      || targetSealStarTalent.stats.criticalImmune || moonGuardTargetCriticalImmune));
  const entryRounds = source.entryRound > 1 ? Math.max(0, 5 - (battle.round - source.entryRound)) : 0;
  const superEntry = entryRounds > 0 && isMitigated && source.hasSummonSkill(request.damageKind === "physical"
    ? "mhxy-super-entry-critical" : "mhxy-super-entry-magic-critical");
  const entryCritical = superEntry ? entryRounds * (request.damageKind === "physical" ? 600 : 400) : !entryRounds || !isMitigated ? 0 : entryRounds * (request.damageKind === "physical"
    ? summonSkillValue(source, "entry-critical", 300, 600)
    : summonSkillValue(source, "entry-magic-critical", 200, 400));
  const peachFeast = request.actionId !== undefined && collector.peachFeastActionId === request.actionId
    && request.abilityId === "basicAttack" && (isAttack || request.trigger === "combo") && source.hasSummonSkill("peach-feast");
  const criticalChanceBps = criticalImmune ? 0 : peachFeast || request.abilityId === "summon_owner_fury" ? BASIS_POINTS
    : Math.max(0, rawCriticalChanceBps + entryCritical + (isMitigated ? accordCriticalBps(collector, source, target) : 0) + (fiendSpell ? 1000 : 0)
      - (request.damageKind === "physical" ? targetStats.physicalCriticalResistanceBps ?? 0
        : request.damageKind === "magic" ? targetStats.magicCriticalResistanceBps ?? 0 : 0));
  let criticalMultiplierBps = Math.max(
    BASIS_POINTS,
    request.damageKind === "physical"
      ? sourceStats.physicalCriticalMultiplierBps ?? DEFAULT_CRITICAL_MULTIPLIER_BPS
      : sourceStats.magicCriticalMultiplierBps
        ?? DEFAULT_CRITICAL_MULTIPLIER_BPS,
  );
  // Serpent shadow assault crit damage is fixed at 1.5x, also for follow-up segments.
  if (request.abilityId === SUMMON_SERPENT_SHADOW_ASSAULT) criticalMultiplierBps = SERPENT_SHADOW_CRITICAL_MULTIPLIER_BPS;
  if (moonStrikeCriticalDamageBps > 0) {
    criticalMultiplierBps += moonStrikeCriticalDamageBps;
  }
  if (superEntry) criticalMultiplierBps += entryRounds * 1_000;
  criticalMultiplierBps += setCriticalBoost?.criticalDamageBonusBps ?? 0;
  // Hualongding: the unit's own crit / spell crit damage result bonus, and the target's crit and berserk damage reduction.
  const dragonCriticalBonusBps = request.damageKind === "physical"
    ? sourceStats.dragonPhysicalCriticalDamageBonusBps ?? 0
    : sourceStats.dragonMagicCriticalDamageBonusBps ?? 0;
  const criticalReductionBps = source.side === target.side ? 0 : targetStats.dragonCriticalDamageReductionBps ?? 0;
  const dragonCriticalBerserkReductionBps = source.side === target.side ? 0 : targetStats.dragonCriticalBerserkReductionBps ?? 0;
  if (dragonCriticalBonusBps > 0 || criticalReductionBps > 0 || dragonCriticalBerserkReductionBps > 0) {
    const boostedCritical = request.damageKind === "magic"
      ? criticalMultiplierBps + dragonCriticalBonusBps
      : criticalMultiplierBps * (BASIS_POINTS + dragonCriticalBonusBps) / BASIS_POINTS;
    criticalMultiplierBps = Math.max(BASIS_POINTS, Math.floor(boostedCritical
      * (BASIS_POINTS - Math.min(BASIS_POINTS, criticalReductionBps)) / BASIS_POINTS - dragonCriticalBerserkReductionBps));
  }
  // Raging flame star burst: the primary target of a sect group spell always crits, guaranteeing at least one crit target.
  let critical = request.damageKind === "magic"
    && !criticalImmune
    && request.isMowangSectSpell === true
    && request.isPrimaryTarget === true
    && (request.targetCount ?? 1) > 1
    && source.activeStarBurst(battle.round) === "mowang_shan/eruption";
  if ((!isItemDamage || hiddenWeaponStar) && !critical && criticalChanceBps > 0) {
    const criticalCheckId = request.damageKind === "physical" ? "physical-critical" : "spell-critical";
    const criticalRollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: request.targetId,
      checkId: criticalCheckId,
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    critical = criticalRollBps < criticalChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: request.targetId,
      checkId: criticalCheckId,
      probabilityBps: criticalChanceBps,
      rollBps: criticalRollBps,
      success: critical,
    });
  }

  const protectionShare = request.trigger === "protect" || request.trigger === "auto-protect";
  const appliesDeathCounters = isMitigated || protectionShare;
  if ((source.hasSkill("advancedJudgment") || summonSkillTier(source, "judgment") > 0) && appliesDeathCounters && !damageTags.includes("judgment")) {
    damageTags.push("judgment");
  }
  // Exorcise: killing a ghost creature also knocks it off the field.
  if (
    appliesDeathCounters
    && (source.hasSummonSkill("mhxy-super-exorcism") || summonSkillTier(source, "exorcism") > 0)
    && isGhostCreature(target)
    && !damageTags.includes("ghost-bane")
  ) {
    damageTags.push("ghost-bane");
  }
  // Matayun: single-target spells have 40% chance to ignore the target's revive, life-saving, and unyielding effects.
  if (
    isAttack
    && request.damageKind === "magic"
    && isSingleTargetSpell(request.abilityId)
    && source.side !== target.side
    && source.hasSummonSkill("horse-treads-clouds")
    && rollSummonChance(
      battle,
      collector,
      random,
      request.actionId,
      source.id,
      target.id,
      "summon.horse-treads-clouds",
      SUMMON_SKILL.horseReviveIgnoreChanceBps,
    )
  ) {
    damageTags.push("revive-ignored");
    if (!damageTags.includes("ghost-bane")) {
      damageTags.push("ghost-bane");
    }
  }
  if (source.activeStarBurst(battle.round) === "tiance/hidden_edge"
    && request.actionId !== undefined && request.trigger === undefined
    && request.damageKind === "physical" && (request.targetCount ?? 1) === 1
    && !damageTags.includes("revive-ignored")) damageTags.push("revive-ignored");
  if (appliesDeathCounters && source.hasSummonSkill("mhxy-super-faith-denial") && source.side !== target.side) {
    if (!damageTags.includes("ghost-bane")) damageTags.push("ghost-bane");
  }
  // Zhouhun zidian 2: shenxiao thunder has 30% chance to stop the target from triggering divine protection, life-saving, or unyielding; knocking down a ghost knocks it away directly.
  if (request.abilityId === "sect_qixing_fangcun_curse_script_star_bolt" && isMitigated && source.side !== target.side
    && hasSealStarSkill(source, 8718)) {
    if (isGhostCreature(target) && !damageTags.includes("ghost-bane")) damageTags.push("ghost-bane");
    if (starTalentRoll(battle, collector, random, request.actionId ?? "round-end", source.id, target.id, 8718, "ignore-revive", 3_000)
      && !damageTags.includes("revive-ignored")) damageTags.push("revive-ignored");
  }
  const reviveIgnored = damageTags.includes("revive-ignored") || wumingHaoming;
  const tianCeRushingDamageBonusBps = request.actionId !== undefined
    && request.damageKind === "physical"
    && sourceState.sectId === "tiance"
    ? source.rushingDamageBonusBps
    : 0;
  /**
   * Tower tuning: blood sweat +10%; warlike and drunk +5% per round, capped
   * at +30%; the enduring reference affix maps to even-round-burst, which
   * rests on odd rounds and gets +100% on even rounds;
   * soldier gets +10% per defeated ally, capped at +50%; catcher mark gives
   * +100% to its source's next attack and is consumed after resolved damage.
   * These bonuses affect active attacks, not poison or ongoing damage.
   */
  const towerBloodSweatDamageBonusBps = isAttack && source.hasTowerMechanic("blood-sweat") ? 1_000 : 0;
  const towerWarlikeDamageBonusBps = isAttack && source.hasTowerMechanic("warlike")
    ? Math.min(3_000, battle.round * 500)
    : 0;
  const towerDrunkDamageBonusBps = isAttack && source.hasTowerMechanic("drunk-ramp")
    ? Math.min(3_000, battle.round * 500)
    : 0;
  const towerEvenRoundDamageBonusBps = isAttack
    && battle.round % 2 === 0
    && source.hasTowerMechanic("even-round-burst")
    ? 10_000
    : 0;
  // Spell damage +50% on odd rounds (wanxiang trial, lihuo aspect).
  const towerOddRoundSpellBonusBps = isAttack
    && battle.round % 2 === 1
    && request.damageKind === "magic"
    && source.hasTowerMechanic("odd-round-spell")
    ? 5_000
    : 0;
  const fallenAllies = source.side === target.side
    ? 0
    : battle.unitsOn(source.side).filter((unit) => unit.countsAsDefeated()).length;
  const towerSoldierDamageBonusBps = isAttack && source.hasTowerMechanic("soldier-ramp")
    ? Math.min(5_000, fallenAllies * 1_000)
    : 0;
  const towerMarkedStatus = target.statuses.find(
    (status): status is Extract<StatusInstance, { statusId: "towerMarked" }> => (
      status.statusId === "towerMarked" && status.sourceId === source.id
    ),
  );
  const towerCatcherDamageBonusBps = isAttack && towerMarkedStatus !== undefined
    ? Math.max(0, towerMarkedStatus.damageMultiplierBps - BASIS_POINTS)
    : 0;
  const towerDamageBonusBps = isMitigated
    ? towerBloodSweatDamageBonusBps
      + towerWarlikeDamageBonusBps
      + towerDrunkDamageBonusBps
      + towerEvenRoundDamageBonusBps
      + towerOddRoundSpellBonusBps
      + towerSoldierDamageBonusBps
      + towerCatcherDamageBonusBps
    : 0;
  const mowangWillDamageBonusBps = request.actionId !== undefined
    && request.damageKind === "magic"
    && request.isMowangSectSpell === true
    && source.isActive()
    && sourceState.sectId === "mowang_shan"
    ? mowangWillStatus?.damageBonusBps ?? 0
    : 0;
  const dragonAbyssStatus = request.actionId !== undefined
    && request.damageKind === "magic"
    && request.isDonghaiGroupSpell === true
    && sourceState.sectId === "donghai_longgong"
    ? source.statuses.find((status): status is Extract<StatusInstance, { statusId: "dragonAbyss" }> => (
        status.statusId === "dragonAbyss"
      ))
    : undefined;
  const dragonAbyssAttackBonusBps = dragonAbyssStatus === undefined
    ? 0
    : dragonAbyssStatus.magicAttackBonusBps + (sourceCombatProfile?.dragonAbyssEnhancementBps ?? 0);
  // Equipment surges modify temporary attack before defense is subtracted.
  const surgeChanceBps = !isMitigated || targetSealStarTalent.stats.criticalImmune
    ? 0
    : request.damageKind === "physical"
      ? clamp((sourcePassives.berserkChanceBps ?? 0) + (sourceStats.berserkChanceBps ?? 0)
        + sourceStarTalent.damage.berserkChanceBonusBps
        + Math.floor(source.rage / 10) * (traitOf(source).berserkPerTenRageBps ?? 0), 0, BASIS_POINTS)
      : sourcePassives.spellSurgeChanceBps ? clamp(sourcePassives.spellSurgeChanceBps +
        (passive(target, 2303) ? 0 : passive(source, 2102)?.[0] ?? 0), 0, BASIS_POINTS) : 0;
  const surgeCheckId = request.damageKind === "physical"
    ? "equipment.berserk-strike" as const
    : "equipment.spell-surge" as const;
  // A spell shares its roll across targets. Physical berserk still rolls per hit.
  const castKey = surgeChanceBps > 0 && request.damageKind === "magic" && request.actionId !== undefined
    ? JSON.stringify([request.actionId, source.id, surgeChanceBps]) : undefined;
  let equipmentSurgeBonusBps = castKey === undefined ? undefined : collector.spellSurgeByCast?.get(castKey);
  if (surgeChanceBps > 0 && equipmentSurgeBonusBps === undefined) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: castKey === undefined ? target.id : source.id,
      checkId: surgeCheckId,
      damageKind: request.damageKind,
      hitIndex: castKey === undefined ? request.hitIndex : undefined,
    });
    const success = rollBps < surgeChanceBps;
    equipmentSurgeBonusBps = !success ? 0 : request.damageKind === "physical"
      ? (sourcePassives.berserkBonusBps ?? 5_000) + sourceStarTalent.damage.berserkEffectBonusBps
      : sourcePassives.spellSurgeBonusBps ?? 0;
    if (castKey !== undefined) (collector.spellSurgeByCast ??= new Map()).set(castKey, equipmentSurgeBonusBps);
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: castKey === undefined ? target.id : source.id,
      checkId: surgeCheckId,
      probabilityBps: surgeChanceBps,
      rollBps,
      success,
      ...(castKey === undefined && request.hitIndex !== undefined ? { hitIndex: request.hitIndex } : {}),
    });
  }
  equipmentSurgeBonusBps ??= 0;
  const surgeAttackBps = !critical && request.damageKind === "physical"
    ? Math.max(0, equipmentSurgeBonusBps - dragonCriticalBerserkReductionBps) : equipmentSurgeBonusBps;

  const horseSingleSpellAttackBonusBps = isAttack && request.damageKind === "magic"
    && source.hasSummonSkill("horse-treads-clouds") && isSingleTargetSpell(request.abilityId)
    ? SUMMON_SKILL.horseSingleSpellAttackBonusBps : 0;
  // Roaring wind break: the more strength points and the more HP the target has lost, the higher the extra attack; halved against non-hero targets.
  const roaringWindAttackBonusBps = isAttack && source.side !== target.side && request.abilityId === "summon_roaring_wind_break"
    ? Math.floor((SUMMON_SKILL.roaringWindMinAttackBps
      + (SUMMON_SKILL.roaringWindMaxAttackBps - SUMMON_SKILL.roaringWindMinAttackBps)
        * pointsRatioBps(source.toState().attributePoints?.strength, source.level) / BASIS_POINTS
        * Math.max(0, target.baseStats.maxHp - target.hp) / Math.max(1, target.baseStats.maxHp))
      / (target.kind === "hero" ? 1 : 2))
    : 0;
  // Serpent shadow assault and sacred tree descent get their temporary attack in calculateDamage.
  const temporaryAttackBonusBps = surgeAttackBps + horseSingleSpellAttackBonusBps + dragonAbyssAttackBonusBps
    + roaringWindAttackBonusBps
    + (request.attackPowerBonusBps ?? 0)
    - (request.damageKind === "physical" && source.hasSummonSkill("mhxy-super-invisibility") && isHidden(source) ? 1_000 : 0);
  const convertedDefense = isMitigated && source.isActive() && rollSummonChance(
    battle, collector, random, request.actionId, source.id, target.id, "summon.shield-conversion",
    summonSkillValue(source, "shield-conversion", 2_000, 3_500), request.hitIndex,
  ) ? Math.floor(sourceStats.physicalDefense * 0.15) : 0;
  const conversionAttack = request.damageKind === "physical" ? convertedDefense : Math.floor(convertedDefense * 0.5);
  // Each point of speed difference adds one point of attack, limited by the level cap, with no extra scaling.
  const firstStrikeStealthAttack = request.damageKind === "physical"
    && source.hasSummonSkill("first-strike")
    && isHidden(source)
    ? Math.floor(Math.min(source.level * 1.5, Math.max(0, sourceStats.speed - targetStats.speed)))
    : 0;
  let attackerPower = !isMitigated
    ? undefined
    : Math.floor((request.damageKind === "physical"
      ? sourceStats.physicalAttack + firstStrikeStealthAttack + conversionAttack + sourceStarTalent.stats.physicalAttackFlat
        + sourceSealStarTalent.stats.physicalAttackFlat
        + sourceSupportStarTalent.stats.physicalAttackFlat
      : sourceStats.magicAttack + conversionAttack + sourceMagicStarTalent.stats.magicAttackFlat
        + masterySpiritBonus(source, request.abilityId) + (request.abilityId === "summon_skyward" ? source.level : 0)
        + (source.hasSummonSkill("lofty-justice") ? Math.floor(source.level * 55 / 100) : 0)) * (BASIS_POINTS + temporaryAttackBonusBps) / BASIS_POINTS
      + sourceStarTalent.damage.attackPowerBonusFlat + sourceMagicStarTalent.damage.attackPowerBonusFlat);
  // Shattering hammer is modeled on Fantasy Westward Journey's lipi with a lower coefficient (WEGO setting): when the unit's attack is higher than the target's,
  // temporary attack adds half the difference and damage x 1; otherwise no attack is added and damage x 0.5. Target defense is subtracted by the shared physical formula.
  let shatteringHammerMultiplierBps = BASIS_POINTS;
  // Estimate the attack difference term from Shattering Hammer. Defense is applied once below.
  if (request.abilityId === "summon_feather_raid" && attackerPower !== undefined) {
    attackerPower = Math.max(0, attackerPower + Math.floor((attackerPower - targetStats.physicalAttack) / 2));
  }
  if (request.abilityId === "summon_shattering_hammer" && attackerPower !== undefined) {
    if (attackerPower > targetStats.physicalAttack) {
      attackerPower += Math.floor((attackerPower - targetStats.physicalAttack) / 2);
    } else {
      shatteringHammerMultiplierBps = 5_000;
    }
  }
  // Nascent spirit tiance: normal attacks or physical spells have a chance to temporarily add level x 1 attack.
  if (attackerPower !== undefined) attackerPower += nascentSectAttackBonus(battle, collector, random, request, source, target);
  const tamingAttack = isMitigated && source.side !== target.side && request.actionId !== undefined;
  const pioneer = tamingAttack && request.damageKind === "physical" && request.isPrimaryTarget !== false
    && hasTaming(source, "pioneer") && rollSummonChance(battle, collector, random, request.actionId,
      source.id, target.id, "taming.pioneer", tamingStrengthChance(source, 4_000), request.hitIndex);
  const ignoresTamingGuard = request.bypassMagicMitigation || tamingAttack && (
    request.damageKind === "physical" && hasTaming(source, "pioneer") && hasTaming(target, "steadfast")
      && rollSummonChance(battle, collector, random, request.actionId, source.id, target.id, "taming.pioneer-steadfast", 5_000, request.hitIndex)
    || request.damageKind === "magic" && hasTaming(source, "focus") && hasTaming(target, "guard-heart")
      && rollSummonChance(battle, collector, random, request.actionId, source.id, target.id, "taming.focus-guard-heart", 5_000, request.hitIndex)
  );
  const shieldPet = MHXY_SUMMON_SKILLS_ENABLED && request.damageKind === "physical" && battle.round > 1
    ? battle.unitsOn(target.side).find(pet => (pet.id === target.id || pet.summonOwnerId === target.id)
      && pet.isActive() && pet.superBooks.shieldQi && battle.round - pet.entryRound < 5) : undefined;
  const shieldDefense = shieldPet ? Math.floor(shieldPet.level * 2 * (5 - battle.round + shieldPet.entryRound) / 5) : 0;
  const rawDefenderGuard = !isMitigated
    ? undefined
    : Math.max(0, defenseAt(targetStats, request.damageKind === "physical" || sourceAbilityForImmunity?.nativeSkillId === 1202 ? "physical" : "magic",
      targetSupportStarTalent.stats.nightDefensePenaltyIgnored ? { ...targetTime, isNight: false } : targetTime)
      + shieldDefense - (ignoresTamingGuard ? tamingDefenseBonus(target, request.damageKind) : 0)
      // Barrier break: ignores the target's defense and the defense from advanced defense skill books.
      - ((request.abilityId === "summon_super_barrier_break" || request.abilityId === "summon_barrier_break") && request.damageKind === "physical"
        ? Math.floor(target.level * (target.hasSummonSkill("mhxy-super-defense") ? 1 : summonSkillValue(target, "defense", 0.8, 1.2))) : 0));
  // Armor break: applies only to physical attacks and can appear once each on headwear and boots, stacking.
  let armorPenetrationBps = isMitigated && request.damageKind === "physical"
    ? sourcePassives.armorPenetrationBps ?? 0
    : 0;
  const awl = passive(source, 2103);
  const armor = passive(target, 2203);
  if (armorPenetrationBps && awl && !armor && treasureRoll(source, awl[0])) armorPenetrationBps *= 2;
  // Pojun star burst: single-target physical attacks ignore 20% defense; qianlong star burst: longgong group spells ignore an extra 10% spirit.
  const sourceStarBurst = request.actionId !== undefined && request.trigger === undefined
    ? source.activeStarBurst(battle.round) : undefined;
  const starBurstDefenseIgnoreBps = sourceStarBurst === "tiance/breakthrough"
    && request.damageKind === "physical" && (request.targetCount ?? 1) <= 1
    ? 2_000
    : sourceStarBurst === "donghai_longgong/tidal_wave" && request.damageKind === "magic" && request.isDonghaiGroupSpell === true
      ? 1_000 : 0;
  let summonRuneFireDefenseIgnoreBps = 0;
  if (isSummonRuneAttack
    && request.damageKind === "magic"
    && sourceSummonRuneEffects?.elementEffect?.element === "fire") {
    const probabilityBps = sourceSummonRuneEffects.elementEffect.magicDefenseIgnoreChanceBps;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: source.id,
      targetId: target.id,
      checkId: "summon.rune.fire-defense-ignore",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    const success = rollBps < probabilityBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: source.id,
      targetId: target.id,
      checkId: "summon.rune.fire-defense-ignore",
      probabilityBps,
      rollBps,
      success,
      ...(request.hitIndex === undefined ? {} : { hitIndex: request.hitIndex }),
    });
    if (success) summonRuneFireDefenseIgnoreBps = sourceSummonRuneEffects.elementEffect.magicDefenseIgnoreBps;
  }
  const defenseIgnoreBps = isMitigated
    ? clamp(
        (request.defenseIgnoreBps ?? 0)
          + (battle.unitsOn(source.side).some(u => u.isActive() && u.hasStatus("moonDomain")) ? 1000 : 0)
          + (schoolSpell && source.hasStatus("dragonAscend") ? 1500 : 0)
          + (request.abilityId === "summon_wind_devour" && (battle.mode !== "pvp" || target.kind === "hero")
            ? 1_000 + Math.floor(2_500 * pointsRatioBps(source.toState().attributePoints?.strength, source.level) / BASIS_POINTS) : 0)
          + sourceStarTalent.damage.defenseIgnoreBonusBps
          + sourceMagicStarTalent.damage.defenseIgnoreBonusBps
          + starBurstDefenseIgnoreBps
          + armorPenetrationBps
          + (pioneer ? 2_000 : 0)
          + nascentSectDefenseIgnoreBps(battle, collector, random, request, source, target)
          + summonRuneFireDefenseIgnoreBps
          + (foxHeartStatus?.defenseIgnoreBps ?? 0)
          + (request.damageKind === "physical" ? sourceStats.physicalDefenseIgnoreBps ?? 0 : 0)
          + (target.kind === "summon" ? request.defenseIgnoreSummonBps ?? 0 : 0)
          + pierceDefenseIgnoreBps(source, request.damageKind === "physical" ? sourceStats.physicalAttack : sourceStats.magicAttack, rawDefenderGuard),
        0,
        BASIS_POINTS,
      )
    : 0;
  const defenderGuard = rawDefenderGuard === undefined
    ? undefined
    : Math.max(0, Math.floor(rawDefenderGuard * (BASIS_POINTS - defenseIgnoreBps) / BASIS_POINTS));
  // Poison is fixed damage: every tick adds the caster's fixed damage stat (0 after the caster leaves).
  let baseAmount = isPoison
    ? request.basePower + (sourceStats.fixedDamage ?? 0)
    : request.basePower;
  let varianceBps: number | undefined;
  let preVarianceAmount: number | undefined;
  if (isMitigated) {
    const damageKind = request.damageKind === "physical" ? "physical" : "magic";
    const calculation = calculateDamage({
      strike: request.strike,
      abilityId: request.abilityId,
      panelPhysicalAttack: sourceState.baseStats.physicalAttack,
      kind: damageKind,
      attack: attackerPower ?? 0,
      defense: defenderGuard ?? 0,
      basePower: request.basePower,
      level: source.level,
      skillLevel: unitSkillLevel(source, request.abilityId),
      targetCount: request.targetCount ?? 1,
    }, rules);
    baseAmount = request.damageKind === "physical"
      ? Math.max(1, Math.floor(calculation.amount * physicalDamageMultiplierAt(sourcePhysicalTime) / BASIS_POINTS
        * shatteringHammerMultiplierBps / BASIS_POINTS))
      : calculation.amount;
    preVarianceAmount = calculation.preVarianceAmount;
    baseAmount += Math.floor(sourceStarTalent.damage.damageFlat + sourceMagicStarTalent.damage.damageFlat
      + (request.damageKind === "magic" ? guiguDamageFlat(sourceState, request.abilityId ?? "") : 0)
      + (request.damageKind === "magic" ? sourceSealStarTalent.stats.magicDamageFlat : sourceSealStarTalent.stats.physicalDamageFlat));
    // Chanxin chixiao 1: the revived target's physical damage result that round increases by the reviver's level.
    const reviveDamage = source.starTalentBattle.wuliangReviveDamage;
    if (request.damageKind === "physical" && reviveDamage?.round === battle.round) baseAmount += reviveDamage.amount;
    // Hualongding chiyan dragon pattern "damage result +N": added only to physical and magic damage against enemies.
    if (source.side !== target.side) baseAmount += sourceStats.dragonDamageFlat ?? 0;
    // Hualongding stealth raid: the next physical attack after a stealth-type status ends adds fixed damage equal to 35% of attack.
    if (isAttack && request.damageKind === "physical" && source.side !== target.side && hasSoulSkill(source, "stealth-raid")
      && source.soulBattle.stealthSeen === true && !isHidden(source)) {
      baseAmount += Math.floor(sourceStats.physicalAttack * SOUL_SKILL.stealthRaidAttackBps / BASIS_POINTS);
      source.soulBattle.stealthSeen = false;
    }
  }
  // Tianmo biyou 3: shadow-flash / shadow windmill add 10% of speed to the damage result, capped at hero level x 1.5.
  // It is wired in as a fixed damage result bonus, without changing the panel attack and defense formulas.
  const tianmoSpeedDamageSkill = request.abilityId === "soul_tianmo_li_shadow-flash"
    || request.abilityId === "sect_tianmo_li_shadow_strike_shadow_fan";
  if (isMitigated && request.damageKind === "physical" && tianmoSpeedDamageSkill
    && (hasSealNativeStarTalent(source, 8860) || hasSealNativeStarTalent(source, 8873))) {
    baseAmount += Math.floor(Math.min(source.level * 1.5, sourceStats.speed * 0.1));
  }
  if (hiddenWeaponStar) baseAmount = Math.floor(baseAmount * (BASIS_POINTS + HIDDEN_WEAPON_STAR_DAMAGE_BPS) / BASIS_POINTS);
  if (request.abilityId !== undefined && getAbility(request.abilityId).tags.includes("hidden-weapon")
    && summonSkillTier(target, "flight") === 1 && !target.isFlightDisabled()) {
    baseAmount = Math.floor(baseAmount * 12_000 / BASIS_POINTS);
  }
  const karmicCycle = isAttack && source.side !== target.side && request.abilityId === "summon_karmic_cycle";
  const karmicDouble = karmicCycle && (target.hasStatus("thickHide") || target.hasStatus("sacredTree")
    || rollSummonChance(battle, collector, random, request.actionId, source.id, target.id,
      "summon.karmic-cycle", SUMMON_SKILL.karmicDoubleChanceBps));
  if (karmicDouble && target.kind !== "hero") baseAmount += source.level;
  // Tiger might: adds damage as a share of the target's current HP, with the share converted from strength points, capped at level x 5.
  if (isAttack && source.side !== target.side && request.abilityId === "summon_tiger_might") {
    const strengthRatioBps = pointsRatioBps(source.toState().attributePoints?.strength, source.level);
    baseAmount += Math.min(source.level * SUMMON_SKILL.tigerMightCapPerLevel,
      Math.floor(target.hp * SUMMON_SKILL.tigerMightCurrentHpBps / BASIS_POINTS * strengthRatioBps / BASIS_POINTS));
  }
  // Spirit guaxiang: spell damage result against enemy non-hero units increases by (level / 2 + 20).
  if (isAttack && request.damageKind === "magic" && source.side !== target.side && target.kind !== "hero"
    && (equipmentPassivesOf(source).guaSpellBonusVsNonCharacter ?? 0) > 0) {
    baseAmount += Math.floor(source.level / 2) + 20;
  }

  const hasDivineBlessing = target.hasTrait("summon.divineBlessing") || summonSkillTier(target, "divine-blessing") > 0;
  const hasJudgment = damageTags.includes("judgment");
  const allowDivineBlessing = !source.hasSummonSkill("mhxy-super-faith-denial") && !hasJudgment && !reviveIgnored && !target.hasStatus("reviveBlocked")
    && summonSkillTier(target, "unyielding") === 0 && !isGhostCreature(target);
  // Block: damage reduction from one chance roll.
  const blockChanceBps = isMitigated ? clamp(targetPassives.blockChanceBps ?? 0, 0, BASIS_POINTS) : 0;
  let blockReductionBps = 0;
  if (blockChanceBps > 0) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "equipment.block",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    const success = rollBps < blockChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "equipment.block",
      probabilityBps: blockChanceBps,
      rollBps,
      success,
      ...(request.hitIndex === undefined ? {} : { hitIndex: request.hitIndex }),
    });
    if (success) {
      blockReductionBps = targetPassives.blockReductionBps ?? 0;
      if (armor && treasureRoll(target, armor[0])) blockReductionBps += armor[1];
    }
  }
  // Fortified defense: extra damage reduction only after the defend command, not under other reduction statuses.
  const guardedStanceBps = isMitigated
    && request.damageKind === "physical"
    && isDefending(target)
    ? targetPassives.guardedStanceBps ?? 0
    : 0;
  // Lucky digits: reduces damage when the last digit of the formula damage matches. The check uses the number before variance, so it is replayable.
  const luckyDigitReductionBps = isMitigated
    && (targetPassives.luckyDigits ?? []).includes(baseAmount % 10)
    ? targetPassives.luckyDigitReductionBps ?? 0
    : 0;
  let setWardReductionBps = 0;
  const wardLoadout = target.toState().setLoadout;
  const wardEffect = getSetEffect(wardLoadout);
  if (isMitigated && wardLoadout && wardEffect?.wardDamageKind === request.damageKind) {
    const overlap = request.damageKind === "physical" ? passive(target, 2204) || passive(target, 3001) : passive(target, 2205);
    const divisor = overlap ? 2 : 1;
    const probabilityBps = Math.floor((getSetTriggerChanceBps(wardLoadout) ?? 0) / divisor);
    const rollBps = readRoll(random, { round: battle.round, actionId: request.actionId,
      sourceId: target.id, targetId: target.id, checkId: "set-ward",
      damageKind: request.damageKind, hitIndex: request.hitIndex });
    const success = rollBps < probabilityBps;
    collector.emit({ type: "ChanceRolled", actionId: request.actionId,
      sourceId: target.id, targetId: target.id, checkId: "set-ward", probabilityBps, rollBps, success });
    if (success) setWardReductionBps = Math.floor((wardEffect.wardReductionBps ?? 0) / divisor);
  }
  const ignoresDefend = request.damageKind === "physical" && (battle.unitsOn(source.side).some(u => u.isActive() && u.hasStatus("boundlessDomain"))
    || request.abilityId === "sect_wanshou_ling_cleave_mountain_call"
    // Cangfeng chixiao 2: hengsao tianxia cannot be defended.
    || request.abilityId === "sect_tiance_hidden_edge_war_march" && (hasNativeStarTalent(source, 8591) || hasNativeStarTalent(source, 8527))
    || request.abilityId === "summon_barrier_break" || request.abilityId === "summon_super_barrier_break"
    || request.abilityId === "sect_wanshou_ling_rampage_beast_surge" && target.kind === "summon");
  const equipmentReductionBps = blockReductionBps + (ignoresDefend ? 0 : guardedStanceBps) + luckyDigitReductionBps + setWardReductionBps;
  const nativeDeathTetherTargetCount = request.targetCount
    ?? (request.abilityId !== undefined && getAbility(request.abilityId).maximumTargets > 1 ? 2 : 1);
  // WEGO setting for the native mingwang path death tether: 30% reduction of enemy single-target damage, 15% of group damage.
  // Old curses have no nativeCurse marker and must not use this new rule.
  const nativeDeathTetherReductionBps = source.side !== target.side
    ? target.statuses.reduce((total, status) => (
      status.statusId === "deathTether" && status.nativeCurse === true
        ? total + (nativeDeathTetherTargetCount > 1 ? 1_500 : 3_000)
        : total
    ), 0)
    : 0;
  // Follow-up segments such as combo, chase, and counter also take the target's sword formation reduction, trait reduction, and hunt mark vulnerability; the attacker's hero damage bonus only counts on active segments.
  const characterModifiers = !isMitigated
    ? { outgoing: 0, incoming: 0, reduction: 0 }
    : request.trigger !== undefined
      ? { ...characterDamageModifiersFor(battle, source, target, request.actionId), outgoing: 0 }
      : characterDamageModifiersFor(battle, source, target, request.actionId);

  const bloodDevourIgnoreReductionBps = isMitigated && request.damageKind === "physical"
    ? Math.min(
        BASIS_POINTS,
        source.statuses.reduce(
          (total, status) => status.statusId === "bloodDevour"
            ? total + status.damageIgnoreReductionBps
            : total,
          0,
        ),
      )
    : 0;
  const stoneSkinReductionBps = isMitigated && target.statuses.some(status =>
    status.statusId === "stoneSkinOpening" && (status.activeFromRound ?? 0) <= battle.round)
    && summonSkillTier(source, "impact") === 0
    && !collector.events.some(event => (event.type === "ActionStarted" || event.type === "ActionSkipped") && event.actorId === target.id)
    && collector.events.filter(event => event.type === "DamageApplied" && event.targetId === target.id
      && (event.damageKind === "physical" || event.damageKind === "magic")).length < 3
    ? summonSkillValue(target, "stone-skin", 1_500, 2_500) : 0;
  // Parry: reduces the first physical damage taken each round.
  const parryReductionBps = !source.hasSummonSkill("mhxy-super-strength") && isMitigated && request.damageKind === "physical" && source.side !== target.side
    && !collector.events.some(event => event.type === "DamageApplied" && event.targetId === target.id && event.damageKind === "physical")
    ? target.hasSummonSkill("mhxy-super-parry") ? 2_000 : summonSkillValue(target, "parry", SUMMON_SKILL.parryReductionBps, SUMMON_SKILL.advancedParryReductionBps) : 0;
  const tianceStatusGuardBps = request.damageKind === "physical"
    && targetStarTalent.rules.some(rule => rule.nativeSkillId === 11022)
    && target.statuses.some(status => status.statusId === "goldenIron"
      || status.statusId === "attackUp" && status.sourceSkillId?.endsWith("_stored_force") === true)
    ? 1_000 : 0;
  // Hualongding fearless: reduces damage on the first hit each battle by the higher of strength or magic points, at most 20%; at most 15% with a shield.
  let soulFearlessReductionBps = 0;
  if (isMitigated && isAttack && source.side !== target.side && hasSoulSkill(target, "fearless") && !target.soulBattle.fearlessUsed) {
    target.soulBattle.fearlessUsed = true;
    soulFearlessReductionBps = Math.min(
      target.hasStatus("shield") ? SOUL_SKILL.fearlessShieldMaxBps : SOUL_SKILL.fearlessMaxBps,
      soulPointsChanceBps(SOUL_SKILL.fearlessMaxBps, higherPoints(targetState.attributePoints), target.level),
    );
  }
  const soulTileSplit = isMitigated && isAttack && request.damageKind === "physical" && source.side !== target.side
    && hasSoulSkill(source, "tile-split") && rollSummonChance(battle, collector, random, request.actionId, source.id, target.id,
      "soul.tile-split", SOUL_SKILL.tileSplitChanceBps, request.hitIndex);
  const petOwnerId = targetState.kind === "summon" ? targetState.summonOwnerId : undefined;
  const petOwner = petOwnerId === undefined ? undefined : battle.findUnit(petOwnerId);
  const tiancePetGuardBps = petOwner !== undefined && (petOwner.hasStatus("fatigued") || petOwner.hasStatus("resting"))
    && starTalentPhysicalRulesFor(petOwner.toState().starTalentIds ?? [], petOwner.toState().starTalentPageId)
      .some(rule => rule.nativeSkillId === 8520)
    ? 1_500 : 0;
  // Shield: applies to all sources in monster battles; in player battles only against targets the unit has taunted.
  const tauntGuardDamageReductionBps = isMitigated && tauntGuardStatus && (battle.mode === "pve" || isAttackingTauntGuardSource)
    ? tauntGuardStatus.damageReductionBps + (
      target.activeStarBurst(battle.round) === "youming_difu/dominion"
        ? DOMINION_STAR_BURST_SHIELD_REDUCTION_BONUS_BPS
        : 0
    )
    : 0;
  const reductions: { source: string; bps: number; private: boolean }[] = [];
  function addReduction(id: string, bps: number, hidden = true) {
    if (bps) reductions.push({ source: id, bps, private: hidden });
  }
  if (isMitigated && !request.bypassMagicMitigation) {
    if (!target.hasStatus("relicLamp")) {
      if (source.kind !== "hero") addReduction("百兽御鼓", buffValues(target, "warDrum", 1201)?.[0] ?? 0);
      addReduction("玄机宝伞", buffValues(target, "umbrella", 1202)?.[0] ?? 0);
      addReduction("金钟罩", buffValues(target, "goldBell", 1405)?.[1] ?? 0);
      addReduction("铁骨盏", buffValues(target, "ironCup", 2201)?.[1] ?? 0);
      const physical = request.damageKind === "physical";
      const ward = passive(target, physical ? 2204 : 2205);
      if (ward && treasureRoll(target, ward[0])) addReduction(physical ? "和氏璧" : "玉清镜", ward[1]);
    }
    addReduction("装备·格挡", blockReductionBps);
    if (!ignoresDefend) addReduction("装备·强化防御", guardedStanceBps);
    addReduction("装备·幸运数字", luckyDigitReductionBps);
    addReduction("套装守护", setWardReductionBps);
    addReduction("人物特性", characterModifiers.reduction);
    const thickHideBps = request.damageKind === "physical" && target.hasStatus("thickHide") ? 2_000 : 0;
    if (thickHideBps > stoneSkinReductionBps) addReduction("thickHide", thickHideBps);
    else addReduction(target.hasSummonSkill("advanced-stone-skin") ? "advanced-stone-skin" : "stone-skin", stoneSkinReductionBps);
    addReduction(target.hasSummonSkill("mhxy-super-parry") ? "超级招架" : target.hasSummonSkill("advanced-parry") ? "高级招架" : "招架", parryReductionBps);
    addReduction("天策星穹·11022", tianceStatusGuardBps);
    addReduction("天策星穹·8520", tiancePetGuardBps);
    // Changkong chixiao 2: in the weakness state after feiji, physical damage -20% when defending, -35% when not.
    if (request.damageKind === "physical" && (hasNativeStarTalent(target, 9360) || hasNativeStarTalent(target, 9331))
      && target.statuses.some(status => status.statusId === "fatigued" && status.allowDefensiveCommands === true)) {
      addReduction("万兽星穹·9331", isDefending(target) ? 2_000 : 3_500);
    }
    // Nushou zidian 2: after the hero is knocked down, damage taken by the pet -20%.
    addReduction("万兽星穹·9341", (petOwner?.starTalentBattle.wanshouPetGuardUntilRound ?? 0) >= battle.round ? 2_000 : 0);
    addReduction("死亡缠绕", nativeDeathTetherReductionBps, false);
    if (request.damageKind === "magic") {
      addReduction("封系星穹", targetSealStarTalent.stats.magicDamageReductionBps);
      if (hasXiaotianGuard(battle, target)) addReduction("镇邪星穹·11405", 2_000);
      addReduction("无量星穹", targetCupGuard);
      addReduction("辅助星穹", targetSupportStarTalent.stats.magicDamageReductionBps);
    } else {
      addReduction("无量星穹", targetWuliangGuard);
      addReduction("辅助星穹", targetSupportStarTalent.stats.physicalDamageReductionBps + targetSupportStarTalent.stats.incomingPhysicalDamageReductionBps);
    }
    addReduction("缥缈", piaoMiaoFirstDamageReductionBps);
    addReduction("化龙鼎·无畏", soulFearlessReductionBps);
    if (source.side !== target.side) addReduction("首领守护", bossGuardBps(battle, target));
    if (!ignoresTamingGuard) addReduction(request.damageKind === "physical" ? "驭兽·坚守" : "驭兽·守心", tamingReductionBps(target, request.damageKind));
    summonDamageReductionBps(source, target, request.damageKind,
      request.abilityId !== undefined && getAbility(request.abilityId).maximumTargets > 1 ? 2 : request.targetCount ?? 1, addReduction);
    addReduction(tauntGuardStatus?.sourceSkillId ?? "tauntGuard", tauntGuardDamageReductionBps, false);
    if (tauntGuardStatus && source.kind === "summon" && hasSupportStarTalentSkill(target, 9555)) addReduction("主宰星穹·9555", 1_500);
    addReduction("灵月星穹·赤霄二", lingyueDamageReductionBps(target.toState(), lingyueBattleStateOf(target), battle.round));
    if (hasSupportStarTalentSkill(target, 12084)) {
      const companions = battle.units.filter(unit => unit.isActive() && unit.id.startsWith(`${target.id}-underworld-companion-`)).length;
      addReduction("通灵星穹·12084", companions >= 2 ? 1_500 : companions === 1 ? 500 : 0);
    }
    for (const status of target.statuses) {
      if (status.statusId !== "damageReduction" && status.statusId !== "setResilience") continue;
      if (status.damageKind !== undefined && status.damageKind !== request.damageKind) continue;
      if (status.statusId === "damageReduction" && ignoresDefend && status.sourceSkillId === "defend") continue;
      addReduction(status.sourceSkillId ?? status.statusId,
        status.statusId === "damageReduction" ? status.amountBps : status.incomingDamageReductionBps, false);
    }
  } else if (!isMitigated) {
    addReduction(targetShieldGuardStatus?.sourceSkillId ?? "lingyueShieldGuard", targetShieldGuardStatus?.damageReductionBps ?? 0, false);
    for (const status of target.statuses) {
      if (status.statusId === "damageReduction" && (status.sourceSkillId?.includes("moon-curse-guard")
        || status.sourceSkillId?.endsWith("_lotus_guard"))) {
        addReduction(status.sourceSkillId, status.amountBps, false);
      }
    }
  }
  // Zhuzai lanyu 1 and 3: each low-HP damage reduction applies only once per round.
  if (isMitigated && !request.bypassMagicMitigation && target.hp * BASIS_POINTS < target.baseStats.maxHp * 3_000) {
    if (request.damageKind === "magic" && hasSupportStarTalentSkill(target, 12076)) target.starTalentBattle.difuMagicGuardRound = battle.round;
    if (request.damageKind === "physical" && hasSupportStarTalentSkill(target, 12077)) target.starTalentBattle.difuPhysicalGuardRound = battle.round;
  }
  const combinedBps = reductions.reduce((sum, entry) => sum + entry.bps, 0);
  const unignoredDamageReductionBps = isMitigated ? Math.min(BASIS_POINTS, combinedBps) : 0;
  const nonMitigatedLingyueReductionBps = isMitigated ? 0 : Math.min(BASIS_POINTS, combinedBps);
  // Mountain-shaker: ignores 50%-100% of the target's damage reduction by the strength point ratio.
  const mountainShakerIgnoreReductionBps = isMitigated && source.side !== target.side
    && request.abilityId === "summon_mountain_shaker"
    ? SUMMON_SKILL.mountainShakerMinIgnoreReductionBps + Math.floor((BASIS_POINTS - SUMMON_SKILL.mountainShakerMinIgnoreReductionBps)
      * pointsRatioBps(source.toState().attributePoints?.strength, source.level) / BASIS_POINTS)
    : 0;
  const soulIgnoreReductionBps = request.soulSilenceResolved === true ? SOUL_SKILL.silenceSpiritIgnoreReductionBps
    : soulTileSplit ? SOUL_SKILL.tileSplitIgnoreReductionBps : 0;
  const calculatedDamageReductionBps = Math.max(0, Math.floor(
    (unignoredDamageReductionBps - bloodDevourIgnoreReductionBps)
      * Math.max(0, BASIS_POINTS - sourceStarTalent.damage.damageIgnoreReductionBps
        - sourceMagicStarTalent.damage.damageIgnoreReductionBps - (jade?.[1] ?? 0)
        - mountainShakerIgnoreReductionBps - soulIgnoreReductionBps) / BASIS_POINTS));
  const cloudPierceIgnoreReductionBps = cloudPierceIgnoresReduction ? calculatedDamageReductionBps : 0;
  const damageReductionBps = cloudPierceIgnoresReduction
    ? 0
    : Math.max(calculatedDamageReductionBps, nonMitigatedLingyueReductionBps);
  const tianmoPhysicalOutputPenaltyBps = isMitigated && request.damageKind === "physical"
    && (hasSealNativeStarTalent(source, 8851) || hasSealNativeStarTalent(source, 8864))
    ? 1_500
    : 0;
  // Fenglei Biyou I drops the bonus side of every percentage pool; penalties, cultivation, crits and flat values stay.
  const restraintBonusOnly = isMitigated && sourceMagicStarTalent.damage.onlyFormationRestraintBonus;
  const withoutBonus = (bps: number): number => restraintBonusOnly ? Math.min(0, bps) : bps;
  const outgoingDamageReductionBps = isMitigated && !request.bypassMagicMitigation
    ? Math.min(
        BASIS_POINTS,
        source.statuses.reduce(
          (total, status) => status.statusId === "setResilience"
            ? total + status.outgoingDamageReductionBps
            : total,
          (source.hasStatus("rainAbundance") ? 5_000 : 0)
            + tianmoPhysicalOutputPenaltyBps
            + sourceSealStarTalent.stats.outgoingDamageReductionBps
            + (source.statuses.some(status => {
              if (status.statusId !== "poison" || status.poisonKind !== "gu") return false;
              const caster = battle.findUnit(status.sourceId);
              return caster !== undefined && evaluateStarTalentSupport({ actor: caster.toState(), abilityId: "" })
                .rules.some(rule => rule.nativeSkillId === 9510);
            }) ? 500 : 0),
        ),
      )
    : 0;
  const summonBaneBps = isMitigated && target.kind === "summon" && damageTags.includes("summon-bane")
    ? rules.damageModifiers.summonBaneBonusBps : 0;
  const surprise = source.hasSummonSkill("surprise-strike") ? 1_500 : source.hasSummonSkill("horizontal-alliance") ? 500 : 0;
  const firstCastBonus = surprise && source.kind === "summon" && source.side !== target.side
    && (isAttack || request.trigger === "magic-combo") && request.abilityId?.startsWith("summon_")
    && !collector.events.some(event => {
      if (event.type !== "ActionStarted" || event.actionId === request.actionId || event.abilityId !== request.abilityId) return false;
      const ally = battle.findUnit(event.actorId);
      return ally?.kind === "summon" && ally.side === source.side;
    }) ? surprise : 0;
  const inheritedWill = source instanceof SummonUnit && source.side !== target.side
    ? source.inheritedWillBps?.reduce((sum, bonus) => sum + bonus, 0) ?? 0 : 0;
  const comboBoost = request.trigger === "combo" && request.damageKind === "physical" && source.hasSummonSkill("unstoppable-combo")
    ? summonSkillValue(source, "combo", 2_500, 5_000) : 0;
  const buildup = collector.buildup;
  const buildupBonus = buildup && buildup.actionId === request.actionId && buildup.sourceId === source.id
    && source.side !== target.side ? buildup.bonusBps : 0;
  const summonResultDamageBonusBps = isMitigated
    ? starDamageBonusBps(battle, source, target, request.damageKind) + buildupBonus + firstCastBonus + inheritedWill + comboBoost + summonDamageBonusBps({
        source, target, damageKind: request.damageKind, element: request.element,
        isAttack, targetCount: request.targetCount ?? 1, abilityId: request.abilityId,
        time: source.entryTime ?? battle.time,
        targetHasActed: collector.events.some(event => event.type === "ActionStarted" && event.actorId === target.id),
      }) : source.side !== target.side && request.trigger !== "execute" ? -summonOutputPenaltyBps(source) : 0;
  // The perception result bonus applies only on a real hit against a hidden target; the tag lets the presentation layer tell this bonus apart
  // instead of guessing from whether the unit has the passive.
  if (
    isMitigated
    && source.side !== target.side
    && isHidden(target)
    && summonSkillTier(source, "perception") > 0
    && !damageTags.includes("perception")
  ) {
    damageTags.push("perception");
  }
  const primaryTargetDamageBonusBps = isMitigated ? clamp(request.primaryTargetBonusBps ?? 0, 0, BASIS_POINTS) : 0;
  const nonCriticalFirstHitBonusBps = isMitigated && !critical
    ? clamp(request.nonCriticalFirstHitBonusBps ?? 0, 0, BASIS_POINTS) : 0;
  const judgmentDamageBonusBps = isMitigated && hasDivineBlessing && hasJudgment
    ? summonSkillTier(source, "judgment") === 1 ? 2_000 : rules.damageModifiers.advancedJudgmentMultiplierBps - BASIS_POINTS : 0;

  // Skill potency is independent from the pet's additive result bonuses.
  const hiddenWeaponPenalty = sourceAbilityForImmunity?.tags.includes("hidden-weapon") ? 0.5 : 1;
  // Hualongding instant strike and instant spell: entry extra actions resolve at 80% damage.
  const soulEntryBps = request.actionId !== undefined && source.soulBattle.entryActionId === request.actionId
    ? SOUL_SKILL.instantDamageBps : BASIS_POINTS;
  let nativeOutput = BASIS_POINTS;
  if (isMitigated) {
    nativeOutput += jade?.[0] ?? 0;
    if (passive(source, 2302)) nativeOutput -= 1500;
    if (passive(source, 2402)) nativeOutput -= 1500;
    if (request.damageKind === "physical") nativeOutput += buffValues(source, "overlord", 21001)?.[0] ?? 0;
    if (request.damageKind === "magic") nativeOutput += buffValues(source, "clearMind", 2101)?.[1] ?? 0;
    if (source.starTalentBattle.openingPet && source.summonOwnerId) {
      const owner = battle.findUnit(source.summonOwnerId);
      const bonus = owner && passive(owner, 2104);
      if (bonus && battle.round <= bonus[1]) nativeOutput += Math.floor(bonus[0] / (battle.mode === "pvp" ? 2 : 1));
    }
    if (fiendSpell) nativeOutput += 1500;
    if (!source.hasStatus("relicLamp")) {
      if (request.damageKind === "magic") nativeOutput += buffValues(source, "riverBook", 12001)?.[0] ?? 0;
      const umbrella = buffValues(source, "umbrella", 1202);
      if (umbrella) nativeOutput = Math.floor(nativeOutput * (BASIS_POINTS - umbrella[0]) / BASIS_POINTS);
    }
    if (target.hasStatus("graveWound") || target.statuses.some(s => s.statusId === "stealthed" && s.sourceSkillId?.endsWith("_1508"))) nativeOutput += 2000;
    if (target.hasStatus("fiendForm")) nativeOutput += 2500;
  }
  nativeOutput = BASIS_POINTS + withoutBonus(nativeOutput - BASIS_POINTS);
  const damageMultiplierBps = isMitigated
    ? Math.floor(Math.max(0, request.damageMultiplierBps ?? BASIS_POINTS) * hiddenWeaponPenalty * soulEntryBps / BASIS_POINTS * (nativeOutput / BASIS_POINTS))
    : BASIS_POINTS;
  const skillAdjustedAmount = Math.floor(baseAmount * damageMultiplierBps / BASIS_POINTS);
  // Stage A: cultivation changes damage results, never the panel attack or defense.
  const cultivationAdjustment = isMitigated
    ? cultivationAdjustmentFor(request.damageKind === "physical" ? "physical" : "magic", source.cultivation, target.cultivation, rules)
    : undefined;
  const cultivationAdjustedAmount = cultivationAdjustment === undefined
    ? skillAdjustedAmount : scaleCultivationDamage(skillAdjustedAmount, cultivationAdjustment);
  const dragonBonusBps = tamingAttack && hasTaming(source, "rising-dragon")
    ? Math.min(3_000, (tamingOf(source)?.dragonStacks ?? 0) * 1_000) : 0;
  const targetUsedHostileAction = collector.events.some(event => event.type === "ActionStarted"
    && event.actorId === target.id && getAbility(event.abilityId).targetSide === "enemy");
  const opportunistBonusBps = tamingAttack && target.kind === "summon" && hasTaming(source, "opportunist")
    && !targetUsedHostileAction ? 3_000 : 0;
  const resultDamageBonusBps = Math.max(-BASIS_POINTS, withoutBonus(summonResultDamageBonusBps + dragonBonusBps + opportunistBonusBps
    + nascentSectResultBonusBps(collector, request, source, target, targetTime)
    + (isMitigated ? soulDamageResultBonusBps(battle, request, source, target) : 0)
    + primaryTargetDamageBonusBps + nonCriticalFirstHitBonusBps + judgmentDamageBonusBps + summonBaneBps
    // Divine weapon: magic damage result bonus, plus the extra bonus for the spell's element.
    + (request.damageKind === "magic" ? (sourcePassives.divineMagicDamageBonusBps ?? 0)
      + (request.element === undefined ? 0 : sourcePassives.divineElementMagicDamageBonusBps?.[request.element] ?? 0) : 0)
    // Jiayushu and wuzhen only raise physical and magic damage against enemies; poison, fixed damage, and damage to allies (including self-damage) are unaffected.
    + (isMitigated && source.side !== target.side
      ? (petCommandStatus?.damageBonusBps ?? 0) + (danceFormationStatus?.damageBonusBps ?? 0) : 0)
    + (request.damageKind === "direct" ? sourceLingyueTalent.fixedDamageBonusBps : 0)
    + (isMitigated && battle.mode === "pve" && !target.isPlayerCharacter() && target.toState().isBoss !== true
      && sourceAbilityForImmunity?.label === "神霄雷法" ? 2_000 : 0)
    + (isMitigated && battle.mode === "pvp" && target.kind !== "system" && isHidden(target)
      && source.statuses.some(status => status.statusId === "perception" && status.sourceSkillId?.endsWith("_ghost_step")) ? 2_000 : 0)));
  const criticalTaming = request.damageKind === "physical"
    ? "precision"
    : request.damageKind === "magic" ? "magic-heart" : undefined;
  const criticalSkillFamily = request.damageKind === "physical"
    ? "critical"
    : request.damageKind === "magic" ? "magic-critical" : undefined;
  const criticalTamingEnabled = criticalSkillFamily !== undefined
    && summonSkillTier(source, criticalSkillFamily) > 0;
  if (source instanceof SummonUnit && source.hasSummonSkill("wind-leverage") && request.damageKind === "physical"
    && source.side !== target.side && (isAttack || request.trigger === "combo")) {
    if (critical) criticalMultiplierBps = Math.floor(criticalMultiplierBps * (8 + source.windLeverageStacks) / 8);
    source.windLeverageStacks = critical ? 0 : Math.min(4, source.windLeverageStacks + 1);
  }
  let criticalTamingBonusBps = 0;
  if (critical && criticalTaming !== undefined && criticalTamingEnabled && tamingAttack
    && request.isPrimaryTarget !== false && hasTaming(source, criticalTaming)
    && rollSummonChance(battle, collector, random, request.actionId, source.id, target.id, `taming.${criticalTaming}`, 3_000, request.hitIndex)) {
    criticalMultiplierBps += 5_000;
  } else if (!critical && criticalTaming !== undefined && criticalTamingEnabled && tamingAttack
    && request.isPrimaryTarget !== false && hasTaming(source, criticalTaming)
    && rollSummonChance(battle, collector, random, request.actionId, source.id, target.id, `taming.${criticalTaming}`, 1_500, request.hitIndex)) {
    criticalTamingBonusBps = 5_000;
  }
  const spellFluctuationBonusBps = hasTaming(source, "focus") ? 1_500 : 0;
  // Nascent spirit tide: against targets below half HP, spell fluctuation always takes the upper bound.
  const tide = hasNascentMastery(source, "tide") && target.hp * 2 < target.baseStats.maxHp;
  const spellFluctuationBps = isMitigated && request.damageKind === "magic" && source.hasSummonSkill("mhxy-super-spell-fluctuation")
    ? superSpellFluctuationBps(readRoll(random, { round: battle.round, actionId: request.actionId, sourceId: source.id, targetId: target.id,
        checkId: "summon.spell-fluctuation", damageKind: request.damageKind, hitIndex: request.hitIndex })) + spellFluctuationBonusBps
    : isMitigated && request.damageKind === "magic" && summonSkillTier(source, "spell-fluctuation") > 0
    ? tide ? summonSkillValue(source, "spell-fluctuation", 12_000, 13_000) + spellFluctuationBonusBps
    : SUMMON_SKILL.spellFluctuationMinBps + spellFluctuationBonusBps + Math.floor(readRoll(random, {
        round: battle.round, actionId: request.actionId, sourceId: request.sourceId,
        targetId: request.targetId, checkId: "summon.spell-fluctuation", damageKind: request.damageKind, hitIndex: request.hitIndex,
      }) * (summonSkillValue(source, "spell-fluctuation", 12_000, 13_000)
        - SUMMON_SKILL.spellFluctuationMinBps + 1) / BASIS_POINTS)
    : undefined;
  if (spellFluctuationBps !== undefined && !damageTags.includes("spell-fluctuation")) {
    damageTags.push("spell-fluctuation");
  }
  // Non-critical taming and spell fluctuation share the skill base. Round only the combined rate.
  const skillRate = BASIS_POINTS + resultDamageBonusBps;
  const spellTamingRate = skillRate + (request.damageKind === "magic" ? criticalTamingBonusBps : 0);
  const spellRate = spellTamingRate + ((spellFluctuationBps ?? BASIS_POINTS) - BASIS_POINTS);
  const resultAdjustedAmount = Math.floor(cultivationAdjustedAmount * skillRate / BASIS_POINTS);
  const spellTamingAmount = Math.floor(cultivationAdjustedAmount * spellTamingRate / BASIS_POINTS);
  const spellAdjustedAmount = Math.floor(cultivationAdjustedAmount * Math.max(0, spellRate) / BASIS_POINTS);
  // Stage C: outgoing battle effects share a pool; target vulnerability and protection follow independently.
  const battleDamageBonusBps = isMitigated ? Math.max(-BASIS_POINTS,
    withoutBonus(setDamageBonusBps + swordIntentAbnormalDamageBonusBps
      + tianmoStealthDamageBonusBps + qixingCurseDamageBonusBps + tianCeRushingDamageBonusBps
      + mowangWillDamageBonusBps + towerDamageBonusBps + characterModifiers.outgoing
      + guixuOutgoingDamageBonusBps(battle, source, target)
      + sourceStarTalent.damage.damageBonusBps
      + tianceTeamDamageBonusBps(battle, source)
      + ((source.kind === "summon" && source.summonOwnerId !== undefined
        && (battle.findUnit(source.summonOwnerId)?.starTalentBattle.wanshouPetFuryUntilRound ?? 0) >= battle.round) ? 3_000 : 0)
      + sourceLingyueTalent.damageBonusBps
      + sourceLingyueTalent.ambushDamageBonusBps
      + (sourceVoidGuardStatus?.damageBonusBps ?? 0)
      + (foxHeartStatus?.damageBonusBps ?? 0)
      + (request.damageKind === "physical"
        ? moonStrikePhysicalDamageBonusBps + moonStrikeAmbushDamageBonusBps
        : 0)
      + sourceMagicStarTalent.damage.damageBonusBps
      + (request.damageKind === "magic" ? guiguDamageBonusBps(sourceState, request.abilityId ?? "", targetState,
        battle.mode === "pve", request.actionId, battle.unitsOn(source.side).filter(unit =>
          unit.kind === "hero" && unit.toState().sectId === "guigu" && unit.toState().pathId === "stargazing").length) : 0)
      + (request.damageKind === "magic" ? sourceSealStarTalent.stats.magicDamageBonusBps : sourceSealStarTalent.stats.physicalDamageBonusBps)
      + sourceSealStarTalent.stats.damageBonusBps + wumingHitBonusBps(battle, source)
      + sourceSupportStarTalent.stats.damageBonusBps
      + (request.damageKind === "physical" ? sourceWuliangPower : 0)
      + companionDamageBonusBps
      + mingwangGhostPetDamageBonusBps
      + (critical ? evaluateStarTalentPhysical({ ...starInput, isCritical: true, roll: undefined }).damage.damageBonusBps
        - evaluateStarTalentPhysical({ ...starInput, roll: undefined }).damage.damageBonusBps
        + evaluateStarTalentMagic({ ...magicStarInput, isCritical: true, roll: undefined }).damage.damageBonusBps
        - evaluateStarTalentMagic({ ...magicStarInput, roll: undefined }).damage.damageBonusBps : 0))
      - outgoingDamageReductionBps,
  ) : 0;
  const battleAdjustedAmount = Math.floor(spellAdjustedAmount * (BASIS_POINTS + battleDamageBonusBps) / BASIS_POINTS);
  const mowangWillIncomingDamageBonusBps = isMitigated ? targetMowangWillStatus?.incomingDamageBonusBps ?? 0 : 0;
  const beastRageIncomingDamageBonusBps = isMitigated ? targetBeastRageStatus?.incomingDamageBonusBps ?? 0 : 0;
  const frenzyIncomingDamageBonusBps = isMitigated && target.hasStatus("frenzy") ? FRENZY_INCOMING_DAMAGE_BONUS_BPS : 0;
  // Isolated: the first damage taken each round increases (no official value; WEGO setting uses 20%).
  const isolatedIncomingDamageBonusBps = isMitigated && target.hasStatus("isolated")
    && !collector.events.some((event) => event.type === "DamageApplied" && event.targetId === target.id)
    ? ISOLATED_FIRST_HIT_BONUS_BPS : 0;
  // Fire-thunder weakness and water-earth weakness: spell damage of the two matching elements increases.
  const elementWeakness = request.damageKind === "magic" && request.element !== undefined
    ? target.statuses.find((status): status is Extract<StatusInstance, { statusId: "fireThunderWeak" | "waterEarthWeak" }> => (
      status.statusId === "fireThunderWeak" && (request.element === "fire" || request.element === "thunder")
      || status.statusId === "waterEarthWeak" && (request.element === "water" || request.element === "earth")))
    : undefined;
  const incomingDamageBonusBps = isMitigated
    ? withoutBonus(summonIncomingDamageBonusBps(target, request.damageKind, request.element,
      request.abilityId !== undefined && getAbility(request.abilityId).maximumTargets > 1 ? 2 : request.targetCount ?? 1)
      + (elementWeakness?.amountBps ?? 0)
      + (request.damageKind === "physical" && target.hasStatus("lotusSanctuary") ? 2_000 : 0)
      + mowangWillIncomingDamageBonusBps + beastRageIncomingDamageBonusBps + frenzyIncomingDamageBonusBps
      + isolatedIncomingDamageBonusBps
      + guixuIncomingDamageBonusBps(battle, source, target)
      + (targetMoonChainStatus?.incomingDamageBonusBps ?? 0)
      + characterModifiers.incoming) : 0;
  const incomingDamageBoostedAmount = Math.floor(battleAdjustedAmount * (BASIS_POINTS + incomingDamageBonusBps) / BASIS_POINTS);
  const shield = tamingOf(target);
  const tamingShield = tamingAttack && hasTaming(target, "shield") && shield?.shieldRound !== battle.round
    && rollSummonChance(battle, collector, random, request.actionId, target.id, source.id, "taming.shield", 1_000, request.hitIndex);
  if (tamingShield && shield) shield.shieldRound = battle.round;
  const afterPercent = Math.floor(incomingDamageBoostedAmount * (BASIS_POINTS - damageReductionBps) / BASIS_POINTS);
  const unreducedFlatAmount = tamingShield ? Math.floor(afterPercent / 2) : afterPercent;
  // Hualongding houtu dragon pattern "damage result taken -N": reduces only damage from enemies, and a hit still deals at least 1.
  const dragonFlatReduction = isMitigated && source.side !== target.side ? targetStats.dragonIncomingFlatReduction ?? 0 : 0;
  const reducedAmount = unreducedFlatAmount > 0 && dragonFlatReduction > 0
    ? Math.max(1, unreducedFlatAmount - dragonFlatReduction) : unreducedFlatAmount;
  const physicalTamingAmount = request.damageKind === "physical" && criticalTamingBonusBps > 0
    ? Math.floor(reducedAmount * (BASIS_POINTS + criticalTamingBonusBps) / BASIS_POINTS)
    : reducedAmount;
  const starMinimum = critical ? sourceMagicStarTalent.damage.criticalDamageFluctuationMinBps
    : sourceMagicStarTalent.damage.damageFluctuationMinBps;
  const starMaximum = critical ? sourceMagicStarTalent.damage.criticalDamageFluctuationMaxBps
    : sourceMagicStarTalent.damage.damageFluctuationMaxBps;
  const starRange = starMinimum !== undefined && starMaximum !== undefined;
  let variedAmount = physicalTamingAmount;
  if (isMitigated && (request.damageKind === "physical" || starRange)) {
    const varianceRollBps = readRoll(random, {
      round: battle.round, actionId: request.actionId, sourceId: request.sourceId,
      targetId: request.targetId, checkId: "damage-variance", damageKind: request.damageKind, hitIndex: request.hitIndex,
    });
    const varied = applyResultVariance(
      physicalTamingAmount,
      varianceRollBps,
      starRange ? starMinimum : BASIS_POINTS - rules.damageFormula.resultVarianceBps,
      starRange ? starMaximum : BASIS_POINTS + rules.damageFormula.resultVarianceBps,
    );
    variedAmount = varied.amount;
    varianceBps = varied.varianceBps;
  }
  const withCultivationFlat = addCultivationFlat(variedAmount, cultivationAdjustment);
  const soulDamageBonus = isMitigated
    ? target.statuses.reduce((total, status) => (
        (status.statusId === "thunderSoul" || status.statusId === "flameSoul")
          && status.sourceId === source.id
          ? total + Math.floor(source.level * status.damagePerLevel * status.stacks)
          : total
      ), 0)
    : 0;
  // The flat soul mark damage bonus is fixed damage and includes the caster's fixed damage stat.
  const soulFixedDamage = soulDamageBonus > 0 ? sourceStats.fixedDamage ?? 0 : 0;
  const starMaxHpDamage = !isMitigated ? 0
    : Math.floor(Math.min((target.baseStats.maxHp * sourceStarTalent.damage.maxHpDamageBps
      + target.hp * sourceStarTalent.damage.currentHpDamageBps) / BASIS_POINTS,
      sourceStarTalent.damage.maxHpDamageCapPerLevel ?? Number.POSITIVE_INFINITY));
  const soulBoostedAmount = withCultivationFlat + soulDamageBonus + soulFixedDamage + starMaxHpDamage;
  // Karmic cycle: the double chance and base damage bonus were already rolled in the base damage stage; the healing branch reuses this damage amount.
  const karmicBaseAmount = soulBoostedAmount;
  if (karmicCycle && !karmicDouble) {
    applyHeal(battle, collector, request.actionId ?? "round-end", source.id, target, karmicBaseAmount, rules, 0, random);
    return null;
  }
  const runeAttack = source.side !== target.side && damageOriginOf(request) === "active" && !isItemDamage;
  const runeDamageBonusBps = runeAttack && (
    source.runeDestinyId === "giant-spirit-yang" && target.runeBattle.revivedRound === battle.round
    || source.runeDestinyId === "vajra-yang" && source.hp * 100 < source.baseStats.maxHp * 20
  ) ? 1000 : 0;
  const runeReductionBps = target.runeDestinyId === "vajra-yin" && target.hp * 100 < target.baseStats.maxHp * 30 ? 1000 : 0;
  const runeDamageBonusFlat = !runeAttack ? 0
    : source.runeDestinyId === "celestial-yang" && source.runeBattle.burstRound === battle.round
      ? source.runeBattle.burstDamageBonus ?? 0
      : source.runeDestinyId === "monk-yang" && source.runeBattle.damageRound === battle.round
        && source.runeBattle.damageTaken * 100 > source.baseStats.maxHp * 25 ? 100 : 0;
  const runeBoosted = (karmicDouble ? karmicBaseAmount * 2 : karmicBaseAmount)
    * (BASIS_POINTS + runeDamageBonusBps) / BASIS_POINTS + runeDamageBonusFlat;
  const incomingAmountBeforeSummonRunes = Math.floor(runeBoosted);
  const sourceRuneElement = sourceSummonRuneEffects?.elementEffect;
  const elementDamageBonusFlat = !isSummonRuneAttack || sourceRuneElement === null || sourceRuneElement === undefined
    ? 0
    : sourceRuneElement.element === "wood"
      ? Math.floor(source.hp / sourceRuneElement.directDamageDivisor) + sourceRuneElement.directDamageFlat
      : sourceRuneElement.element === "water"
        ? Math.floor(sourceStats.speed / sourceRuneElement.directDamageDivisor) + sourceRuneElement.directDamageFlat
        : 0;
  const sourceBagua = sourceSummonRuneEffects?.bagua;
  const baguaDamageBonusFlat = isSummonRuneAttack
    && sourceBagua !== null
    && sourceBagua !== undefined
    && incomingAmountBeforeSummonRunes % 10 === sourceBagua.digit
    ? sourceBagua.damageBonusFlat
    : 0;
  const targetBagua = targetSummonRuneEffects?.bagua;
  const targetBaguaReductionCount = collector.events.filter((event) => (
    event.type === "DamageApplied"
      && event.targetId === target.id
      && event.summonRuneReductionBps !== undefined
  )).length;
  const summonRuneReductionBps = source.side !== target.side
    && targetBagua !== null
    && targetBagua !== undefined
    && battle.round % 10 === targetBagua.digit
    && targetBaguaReductionCount < 3
    ? targetBagua.reductionBps
    : 0;
  const summonRuneDamageBonusFlat = elementDamageBonusFlat + baguaDamageBonusFlat;
  const entryWard = request.damageKind === "magic" && !request.bypassMagicMitigation
    && battle.round - target.entryRound < 2 && target.hasSummonSkill("mhxy-super-magic-resistance");
  const incomingAmount = Math.floor(
    (entryWard ? 0.5 : 1) * (incomingAmountBeforeSummonRunes + summonRuneDamageBonusFlat)
      * (BASIS_POINTS - summonRuneReductionBps) / BASIS_POINTS,
  );
  const superAlliance = source.hasSummonSkill("mhxy-super-alliance");
  let allianceBonus = 0;
  if (source instanceof SummonUnit && source.speciesId && source.side !== target.side && request.damageKind === "physical"
    && (superAlliance || summonSkillTier(source, "alliance") > 0) && incomingAmount > 0) {
    const others = new Set(battle.unitsOn(source.side).flatMap(unit =>
      unit instanceof SummonUnit && unit.isActive() && unit.speciesId && unit.speciesId !== source.speciesId ? [unit.speciesId] : []));
    const count = Math.min(4, others.size);
    allianceBonus = superAlliance ? Math.floor(incomingAmount * 2 * count ** 2 / 100) + Math.floor(source.level * count / 4)
      : Math.floor(source.level * count * summonSkillValue(source, "alliance", 18, 25) / 100);
  }
  const teamAdjustedAmount = applyTeamDamageModifiers(battle, source, target, request, incomingAmount + allianceBonus, random, withoutBonus);
  const dungeonAdjustedAmount = Math.floor(teamAdjustedAmount
    * (battle.lifecycle?.damageMultiplierBps?.(battle, source.id, target.id, request.damageKind) ?? BASIS_POINTS) / BASIS_POINTS);
  const ignoresFaith = source.hasSummonSkill("mhxy-super-faith-denial");
  const superAbsorb = !ignoresFaith && request.element && target.hasSummonSkill(`mhxy-super-${request.element}-absorption`);
  let absorbedElement = ignoresFaith || superAbsorb ? 0 : absorbSpellElement(battle, collector,
    { ...request, bypassMagicMitigation }, target, dungeonAdjustedAmount, random);
  let amount = dungeonAdjustedAmount - absorbedElement;
  if (amount > 0 && source.side !== target.side) {
    amount = Math.floor(amount * (BASIS_POINTS + withoutBonus(warSoulDamageBonusBps(source, request.damageKind))
      - warSoulDamageReductionBps(target)) / BASIS_POINTS);
  }
  // Items and damage shares already carry their final amount.
  const fixedShare = isItemDamage || protectionShare || request.trigger === "guixu-link" || request.trigger === "treasure-follow-up";
  if (fixedShare) amount = isItemDamage ? baseAmount : request.basePower;
  if (amount > 0 && target.hasStatus("unloadForce")) {
    amount = Math.floor(amount * 6_500 / BASIS_POINTS);
    emitStatusRemovals(collector, request.actionId ?? "round-end", target.id, target.id,
      target.removeStatuses(status => status.statusId === "unloadForce"));
  }
  if (request.abilityId === "basicAttack" && source.side === target.side) {
    amount = Math.floor(amount / 10);
  }
  // Physical and magic crits multiply the complete hit once, before damage sharing and shields.
  if (isMitigated && !fixedShare && source.side !== target.side) {
    if (request.abilityId === "summon_super_barrier_break" && isDefending(target)) amount *= 2;
    if ((source.superBooks.dazedThrough ?? 0) >= battle.round) amount = Math.floor(amount * 0.9);
    if (request.damageKind === "physical" && source.hasSummonSkill("mhxy-super-strength") && target.hasSummonSkill("mhxy-super-defense")) amount = Math.floor(amount * 0.8);
  }
  const beforeCritical = amount;
  // Fixed damage crits only when a star talent explicitly gives a crit chance, and a crit still multiplies by the multiplier.
  if ((isMitigated || isDirect) && critical && (!fixedShare || (isItemDamage && hiddenWeaponStar))) {
    if (source.hasSummonSkill(request.damageKind === "magic" ? "mhxy-super-magic-critical" : "mhxy-super-critical")
      && rollSummonChance(battle, collector, random, request.actionId, source.id, target.id,
        "summon.super-critical", request.damageKind === "magic" ? 1_000 : 2_500, request.hitIndex)) {
      criticalMultiplierBps = 30_000 + readRoll(random, { round: battle.round, actionId: request.actionId,
        sourceId: source.id, targetId: target.id, checkId: "summon.super-critical", hitIndex: request.hitIndex });
    }
    if (target.hasSummonSkill("mhxy-super-luck")) criticalMultiplierBps = Math.max(BASIS_POINTS, criticalMultiplierBps - 5_000);
    amount = Math.floor(amount * criticalMultiplierBps / BASIS_POINTS);
  }
  if (request.maximumAmount !== undefined) amount = Math.min(amount, request.maximumAmount);
  const afterCritical = amount;
  // Block value, following Fantasy Westward Journey: flat, last, unaffected by percentages and crits; a hit still deals at least 1.
  // Player tests there measured half the block value while defending. Pierce only ignores defense, so it does not touch this.
  if (amount > 0 && isMitigated && request.damageKind === "physical" && !fixedShare && source.side !== target.side) {
    const block = targetStats.physicalBlock ?? 0;
    amount = Math.max(1, amount - (isDefending(target) && !ignoresDefend ? Math.floor(block / 2) : block));
  }
  const afterBlock = amount;
  if (amount > 0 && !fixedShare && source.side !== target.side) {
    if (target.hasSummonSkill("mhxy-super-invisibility") && isHidden(target)) amount = Math.floor(amount * 0.9);
    if (target.hasSummonSkill("mhxy-super-spirit-focus")) {
      const roll = readRoll(random, { round: battle.round, actionId: request.actionId, sourceId: source.id,
        targetId: target.id, checkId: "summon.super-focus", hitIndex: request.hitIndex });
      amount = Math.floor(amount * (99 - Math.floor(roll / 1_000)) / 100);
    }
  }
  const beforeSuperAbsorb = amount;
  if (superAbsorb && !fixedShare) {
    absorbedElement = absorbSpellElement(battle, collector, { ...request, bypassMagicMitigation }, target, amount, random);
    amount -= absorbedElement;
  }
  // WEGO rule: ordinary attacks rounded down to zero miss. Full mitigation and absorption have their own results.
  if (amount <= 0 && isMitigated && !fixedShare && absorbedElement === 0 && damageReductionBps < BASIS_POINTS) {
    collector.emit({ type: "DamageEvaded", trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId, sourceId: request.sourceId, targetId: target.id,
      damageKind: request.damageKind, probabilityBps: BASIS_POINTS });
    return null;
  }
  // Flower graft: avoids hidden weapon damage and restores HP by a share of the avoided amount.
  if (amount > 0 && source.side !== target.side && target.hasSummonSkill("flower-graft")
    && (isItemDamage || sourceAbilityForImmunity?.tags.includes("hidden-weapon") === true)) {
    collector.emit({ type: "DamagePrevented", trigger: request.trigger, hitIndex: request.hitIndex,
      actionId: request.actionId, sourceId: request.sourceId,
      targetId: target.id, damageKind: request.damageKind, reason: "flower-graft" });
    applyHeal(battle, collector, request.actionId ?? "round-end", target.id, target,
      Math.floor(amount * SUMMON_SKILL.flowerGraftHealBps / BASIS_POINTS), rules, 0, random, 0);
    return null;
  }
  const beforeLink = amount;
  if (request.splitLinkedDamage) amount = request.splitLinkedDamage(amount);
  // Protect splits the computed damage after dodge: the protector takes its share as fixed damage with no dodge roll; the rest falls on the original target as usual.
  const beforeProtection = amount;
  const protection = isExplicitSingleTargetAttack
    ? resolveProtection(battle, collector, request, source, target, amount, random) : undefined;
  if (protection !== undefined) {
    collector.emit({
      type: "TargetRedirected", actionId: request.actionId ?? `r${battle.round}-protect`,
      actorId: request.sourceId, requestedTargetId: target.id, forcedTargetId: protection.protector.id, reason: "protect",
    });
    applyDamage(battle, collector, { actionId: request.actionId, sourceId: request.sourceId, targetId: protection.protector.id,
      damageKind: "direct", basePower: protection.protectorAmount, trigger: protection.trigger }, random, rules);
    amount = protection.targetAmount;
    // Pojun chixiao 2: when hengsao tianxia, yigu zuoqi, or shibukedang is protected, deals extra damage of 5% of the original target's max HP to it, once per round.
    if (TIANCE_BURST_SKILLS.has(request.abilityId ?? "") && source.starTalentBattle.tianceProtectedBonusRound !== battle.round
      && (hasNativeStarTalent(source, 8552) || hasNativeStarTalent(source, 8514))) {
      source.starTalentBattle.tianceProtectedBonusRound = battle.round;
      amount += Math.floor(target.baseStats.maxHp / 20);
    }
  }
  // Tongling biyou 1: while mamian is on the field, mamian takes 20% of the spell damage dealt to the owner.
  if (request.damageKind === "magic" && source.side !== target.side && amount > 0 && hasSupportStarTalentSkill(target, 12073)) {
    const horse = battle.units.find(unit => unit.isActive() && unit.id.startsWith(`${target.id}-underworld-companion-horse-face-`));
    const share = Math.floor(amount * 2_000 / BASIS_POINTS);
    if (horse && share > 0) {
      applyDamage(battle, collector, { actionId: request.actionId, sourceId: request.sourceId, targetId: horse.id,
        damageKind: "direct", basePower: share, trigger: "protect" }, random, rules);
      amount -= share;
    }
  }
  const beforeSealedRune = amount;
  if (runeReductionBps > 0) amount = Math.floor(amount * (BASIS_POINTS - runeReductionBps) / BASIS_POINTS);
  const beforeDemonSoulRune = amount;
  if (target.runeDestinyId === "demon-soul-yin" && hasSealTypeStatus(target)) amount = Math.max(0, amount - 100);
  // Tianshi hejing: under piaomiao charm, 30% chance to be immune to a lethal hit; piaomiao charm disappears after triggering.
  if (!reviveIgnored && target.isActive() && target.hasStatus("firstAttackImmune") && hasSealStarSkill(target, 8716)
    && amount - target.statuses.reduce((sum, status) => status.statusId === "shield" ? sum + status.amount : sum, 0) >= target.hp
    && starTalentRoll(battle, collector, random, request.actionId ?? "round-end", target.id, target.id, 8716, "lethal-immunity", 3_000)) {
    emitStatusRemovals(collector, request.actionId ?? "round-end", target.id, target.id,
      target.removeStatuses(status => status.statusId === "firstAttackImmune"));
    collector.emit({ type: "DamagePrevented", trigger: request.trigger, hitIndex: request.hitIndex, actionId: request.actionId,
      sourceId: request.sourceId, targetId: target.id, damageKind: request.damageKind, reason: "first-attack-immune" });
    return null;
  }
  let shieldAbsorbed = 0;
  for (const activeShield of target.statuses) {
    if (activeShield.statusId !== "shield") continue;
    const shieldResolution = target.absorbShield(amount - shieldAbsorbed);
    if (!shieldResolution.absorbed) break;
    shieldAbsorbed += shieldResolution.absorbed;
    collector.emit({
      type: "ShieldAbsorbed",
      abilityId: request.abilityId,
      hitIndex: request.hitIndex,
      shieldSourceId: activeShield.sourceId,
      sourceSkillId: activeShield.sourceSkillId,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      amount: shieldResolution.absorbed,
      remaining: shieldResolution.remaining,
    });
  }
  let healthDamage = amount - shieldAbsorbed;
  const cup = buffValues(target, "ironCup", 2201);
  if (isMitigated && healthDamage > 1 && cup && (target.starTalentBattle.cupTriggers ?? 0) < 3 && treasureRoll(target, cup[2])) {
    target.starTalentBattle.cupTriggers = (target.starTalentBattle.cupTriggers ?? 0) + 1;
    healthDamage = 1;
  }
  const immortalityTriggered = healthDamage >= target.hp && !reviveIgnored && target.hasStatus("setImmortality");
  if (immortalityTriggered) {
    const removed = target.removeStatuses((status) => status.statusId === "setImmortality", 1);
    for (const status of removed) {
      collector.emit({
        type: "StatusRemoved",
        actionId: request.actionId ?? "round-end",
        sourceId: request.sourceId,
        targetId: target.id,
        statusId: status.statusId,
        sourceSkillId: status.sourceSkillId,
      });
    }
    healthDamage = Math.max(0, target.hp - 1);
  }
  // Lingshe chudong: grants immunity to the first lethal hit that round; after keeping 1 HP the death immunity is lost and other bonuses stay.
  const formationGuard = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "formationSkill" }> => (
    status.statusId === "formationSkill" && status.lethalGuard === true));
  if (formationGuard !== undefined && !immortalityTriggered && !reviveIgnored && target.isActive() && healthDamage >= target.hp) {
    healthDamage = Math.max(0, target.hp - 1);
    target.removeStatuses(status => status.statusId === "formationSkill" && status.lethalGuard === true, 1);
    const { lethalGuard: _used, ...remaining } = formationGuard;
    target.applyStatusInstance(remaining);
  }
  // Pansi guard net: checked once against the per-battle / per-round limits before lethal damage enters the life-saving branch.
  // The guard net itself keeps 1 HP, then the lifeGuard of the same status restores pansiGuardNetHp; the source text only says
  // "keeps some HP", and ruying suixing raises the guard net effect by level; the HP per level is a WEGO setting.
  let pansiGuardNetStatus: Extract<StatusInstance, { statusId: "lifeGuard" }> | undefined;
  let pansiGuardNetTriggerCountBefore = 0;
  const pansiGuardNetLethalDamage = healthDamage;
  const pansiGuardNetTalentId = [2257, 2255, 2258, 2254].find((nativeTalentId) => (
    hasSealNativeStarTalent(target, nativeTalentId)
  ));
  if (!immortalityTriggered && !reviveIgnored && target.isActive()
    && healthDamage >= target.hp
    && pansiGuardNetTalentId !== undefined
    && !target.hasStatus("lifeGuard")) {
    const triggerCount = target.starTalentBattle.pansiGuardNetTriggerCount ?? 0;
    const removesRoundLimit = hasSealNativeStarTalent(target, 9660)
      || hasSealNativeStarTalent(target, 9673);
    const maxPerBattle = removesRoundLimit ? 4 : 3;
    const triggeredThisRound = target.starTalentBattle.pansiGuardNetLastTriggerRound === battle.round;
    if (triggerCount < maxPerBattle && (removesRoundLimit || !triggeredThisRound)) {
      const targetState = target.toState();
      const evaluation = evaluateStarTalentSeal({
        actor: targetState,
        talentIds: targetState.starTalentIds,
        pageId: targetState.starTalentPageId,
        abilityId: request.abilityId ?? "pansi-guard-net",
        target: targetState,
        isMonsterBattle: battle.mode === "pve",
        actorWasDowned: true,
        actorHasSilkwormCocoon: target.hasStatus("setSilkwormCocoon"),
        guardNetTriggerCountThisBattle: triggerCount,
        guardNetTriggeredThisRound: triggeredThisRound,
        roll: (checkId, chanceBps) => {
          const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
          return match !== null && starTalentRoll(
            battle,
            collector,
            random,
            request.actionId ?? "round-end",
            target.id,
            target.id,
            Number(match[1]),
            match[2],
            chanceBps,
          );
        },
      });
      const guardHook = evaluation.hooks.find((hook) => hook.event === "pansi-guard-net");
      if (guardHook !== undefined && evaluation.chances.some((chance) => (
        chance.nativeTalentId === guardHook.nativeTalentId
          && chance.checkId.endsWith(".guard-net")
          && chance.success === true
      ))) {
        const sourceSkillId = `star-talent.${guardHook.nativeTalentId}`;
        const repeatDivisor = 2 ** Math.max(0, triggerCount);
        const status: Extract<StatusInstance, { statusId: "lifeGuard" }> = {
          statusId: "lifeGuard",
          sourceId: target.id,
          remainingRounds: 1,
          amount: Math.max(1, Math.floor(pansiGuardNetHp(target) / repeatDivisor)),
          sourceSkillId,
        };
        target.applyStatusInstance(status);
        emitStarTalentStatusApplied(collector, request.actionId ?? "round-end", target.id, target, status);
        pansiGuardNetStatus = status;
        pansiGuardNetTriggerCountBefore = triggerCount;
        target.starTalentBattle.pansiGuardNetTriggerCount = triggerCount + 1;
        target.starTalentBattle.pansiGuardNetLastTriggerRound = battle.round;
      }
    }
  }
  const lifeGuardStatus = !immortalityTriggered && !reviveIgnored
    ? target.statuses.find((status): status is Extract<StatusInstance, { statusId: "lifeGuard" }> => (
        status.statusId === "lifeGuard"
          && !(isGhostCreature(target) && lingyueAbilityKey(status.sourceSkillId ?? "") === "voidGuard")
      ))
    : undefined;
  const lifeGuardTriggered = healthDamage >= target.hp && lifeGuardStatus !== undefined;
  if (lifeGuardTriggered) {
    const removed = target.removeStatuses((status) => status.statusId === "lifeGuard", 1);
    for (const status of removed) {
      collector.emit({
        type: "StatusRemoved",
        actionId: request.actionId ?? "round-end",
        sourceId: request.sourceId,
        targetId: target.id,
        statusId: status.statusId,
        sourceSkillId: status.sourceSkillId,
      });
    }
    healthDamage = Math.max(0, target.hp - 1);
  }
  // Fortitude: rolled once on every lethal hit, not consumed; the chance is amplified by luck.
  const lastStandChanceBps = healthDamage >= target.hp && !reviveIgnored
    ? fortuneSurvivalChanceBps(targetPassives.lastStandChanceBps ?? 0, target.baseStats.fortune)
    : 0;
  let lastStandTriggered = false;
  if (lastStandChanceBps > 0) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "equipment.last-stand",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    lastStandTriggered = rollBps < lastStandChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "equipment.last-stand",
      probabilityBps: lastStandChanceBps,
      rollBps,
      success: lastStandTriggered,
      ...(request.hitIndex === undefined ? {} : { hitIndex: request.hitIndex }),
    });
    if (lastStandTriggered) {
      healthDamage = Math.max(0, target.hp - 1);
    }
  }
  const swordProtector = !immortalityTriggered && !lifeGuardTriggered && !reviveIgnored && healthDamage >= target.hp
    ? battle.units.find((unit) => (
        unit.id !== target.id
          && unit.side === target.side
          && unit.kind === "summon"
          && unit.isActive()
          && unit.hasStatus("swordGuardian")
      ))
    : undefined;
  const swordProtectionStatus = swordProtector?.statuses.find((status) => status.statusId === "swordGuardian");
  const swordGuardianTriggered = swordProtector === undefined || swordProtectionStatus === undefined
    ? false
    : swordProtectionStatus.availableOnRound === undefined
      ? swordProtector?.consumeSwordGuardian() ?? false
      : swordProtector.consumeSwordSpirit(battle.round);
  if (swordGuardianTriggered) {
    healthDamage = Math.max(0, target.hp - 1);
  }
  const divineBlessingStatus = allowDivineBlessing && !immortalityTriggered && !lifeGuardTriggered && !swordGuardianTriggered
    ? target.statuses.find((status): status is Extract<StatusInstance, { statusId: "divineBlessing" }> => (
        status.statusId === "divineBlessing"
      ))
    : undefined;
  const divineBlessingTriggered = healthDamage >= target.hp
    && divineBlessingStatus !== undefined
    && !target.hasTowerMechanic("devout-revive");
  let towerDevoutTriggered = false;
  if (
    healthDamage >= target.hp
    && divineBlessingStatus !== undefined
    && target.hasTowerMechanic("devout-revive")
  ) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "tower.devout-revive",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    towerDevoutTriggered = rollBps < TOWER_DEVOUT_REVIVE_CHANCE_BPS;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "tower.devout-revive",
      probabilityBps: TOWER_DEVOUT_REVIVE_CHANCE_BPS,
      rollBps,
      success: towerDevoutTriggered,
      ...(request.hitIndex === undefined ? {} : { hitIndex: request.hitIndex }),
    });
  }
  // Divine protection (equipment passive): when status-based divine protection did not catch the hit, rolls a revive on each lethal hit; the chance is amplified by luck.
  const divineRescueChanceBps = healthDamage >= target.hp && allowDivineBlessing && !divineBlessingTriggered
    ? fortuneSurvivalChanceBps(targetPassives.divineRescueChanceBps ?? 0, target.baseStats.fortune)
    : 0;
  let divineRescueTriggered = false;
  if (divineRescueChanceBps > 0) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "equipment.divine-rescue",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    divineRescueTriggered = rollBps < divineRescueChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "equipment.divine-rescue",
      probabilityBps: divineRescueChanceBps,
      rollBps,
      success: divineRescueTriggered,
      ...(request.hitIndex === undefined ? {} : { hitIndex: request.hitIndex }),
    });
  }
  let putuoStarTalentReviveTriggered = false;
  if (healthDamage >= target.hp && target.kind === "hero" && allowDivineBlessing
    && targetSupportStarTalent.rules.some(rule => rule.nativeSkillId === 7601)) {
    const checkId = "star-talent.7601.divine-blessing" as const;
    const rollBps = readRoll(random, { round: battle.round, actionId: request.actionId,
      sourceId: target.id, targetId: target.id, checkId });
    putuoStarTalentReviveTriggered = rollBps < 2_000;
    collector.emit({ type: "ChanceRolled", actionId: request.actionId, sourceId: target.id, targetId: target.id,
      checkId, probabilityBps: 2_000, rollBps, success: putuoStarTalentReviveTriggered });
  }
  // Nascent spirit nanhai_putuo: 20% chance of divine protection when downed, restoring 15% HP; +10% when the unit has another divine protection effect, no effect with ghost spirit.
  let nascentBlessingTriggered = false;
  if (healthDamage >= target.hp && hasNascentSect(target, "nanhai_putuo")
    && allowDivineBlessing
    && !divineBlessingTriggered && !divineRescueTriggered && !towerDevoutTriggered && !putuoStarTalentReviveTriggered) {
    const otherBlessing = target.hasTrait("summon.divineBlessing") || summonSkillTier(target, "divine-blessing") > 0
      || (targetPassives.divineRescueChanceBps ?? 0) > 0;
    nascentBlessingTriggered = rollSummonChance(battle, collector, random, request.actionId, target.id, target.id, "nascent.sect-blessing",
      otherBlessing ? 3_000 : 2_000);
  }
  // Nascent spirit pansi_ling: once per battle, the guard net keeps HP when knocked down; always triggers when knocked down by a system character, otherwise 50%.
  if (healthDamage >= target.hp && !nascentBlessingTriggered && hasNascentSect(target, "pansi_ling") && !target.nascentGuardNetUsed
    && !reviveIgnored && rollSummonChance(battle, collector, random, request.actionId, target.id, target.id, "nascent.sect-pansi",
      source.kind === "system" ? BASIS_POINTS : 5_000)) {
    target.nascentGuardNetUsed = true;
    nascentBlessingTriggered = true;
  }
  const blessing = !reviveIgnored && healthDamage >= target.hp && target.isActive() && !target.hasStatus("soulSevered")
    ? target.statuses.find(s=>s.statusId==="birthBlessing" || s.statusId==="deception") : undefined;
  // The caster of the consumed status determines the heal, never the attacker or the victim's HP pool.
  const blessingLevel = blessing ? unitSkillLevel(battle.getUnit(blessing.sourceId), blessing.sourceSkillId) : 0;
  let lethalReviveHp: number | undefined;
  if (blessing) {
    lethalReviveHp = blessing.statusId === "birthBlessing"
      ? reviveHpAtSkillLevel(5, blessingLevel)
      : deceptionRevivalHp(blessingLevel);
  } else if (divineBlessingTriggered) {
    lethalReviveHp = Math.max(1, Math.floor(target.baseStats.maxHp * divineBlessingStatus.hpPercentBps / BASIS_POINTS));
  } else if (divineRescueTriggered) {
    lethalReviveHp = necklaceRevivalHp(target.level);
  } else if (towerDevoutTriggered) {
    lethalReviveHp = Math.max(1, Math.floor(target.baseStats.maxHp * 3_000 / BASIS_POINTS));
  } else if (putuoStarTalentReviveTriggered || nascentBlessingTriggered) {
    // Chunyu chixiao 1: +15% healing the first time star power triggers in a battle.
    lethalReviveHp = Math.max(1, Math.floor(target.baseStats.maxHp * 1_500 / BASIS_POINTS
      * (putuoStarTalentReviveTriggered && !target.starTalentBattle.putuoBlessingTriggered
        && hasSupportStarTalentSkill(target, 9029) ? 1.15 : 1)));
  }
  if (putuoStarTalentReviveTriggered) target.starTalentBattle.putuoBlessingTriggered = true;
  if (divineBlessingTriggered || towerDevoutTriggered) {
    const removed = target.removeStatuses((status) => status.statusId === "divineBlessing", 1);
    for (const status of removed) {
      collector.emit({
        type: "StatusRemoved",
        actionId: request.actionId ?? "round-end",
        sourceId: request.sourceId,
        targetId: target.id,
        statusId: status.statusId,
        sourceSkillId: status.sourceSkillId,
      });
    }
  }
  // Summon divine protection reads the owner's luck (copied onto the summon snapshot on entry).
  const pomelo = target.hasSummonSkill("pomelo-rebirth");
  const summonDivineBlessingChanceBps = pomelo ? 4_000 : fortuneSurvivalChanceBps(
    Math.floor((summonSkillTier(target, "divine-blessing") === 1 ? 1_500 : rules.summon.divineBlessingChanceBps)
      * (target.baseStats.summonDivineBlessingChanceMultiplierBps ?? BASIS_POINTS) / BASIS_POINTS),
    target.baseStats.fortune,
  );
  const divineBlessingRollBps = healthDamage >= target.hp && hasDivineBlessing && allowDivineBlessing
    ? readRoll(random, {
        round: battle.round,
        actionId: request.actionId,
        sourceId: request.sourceId,
        targetId: request.targetId,
        checkId: pomelo ? "summon.pomelo-rebirth" : "summon.divine-blessing",
        damageKind: request.damageKind,
        hitIndex: request.hitIndex,
      })
    : undefined;

  if (divineBlessingRollBps !== undefined) {
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: request.targetId,
      checkId: pomelo ? "summon.pomelo-rebirth" : "summon.divine-blessing",
      probabilityBps: summonDivineBlessingChanceBps,
      rollBps: divineBlessingRollBps,
      success: divineBlessingRollBps < summonDivineBlessingChanceBps,
    });
  }

  // Mingwang chixiao 3: the once-per-round curses (set, star burst) also get one more trigger chance.
  const curseBoost = hasSupportStarTalentSkill(target, 9557);
  const fearStatus = target.statuses.find(
    (status): status is Extract<StatusInstance, { statusId: "fearOnFirstHit" }> => (
      status.statusId === "fearOnFirstHit"
        && (status.oncePerRound !== true || !status.triggeredThisRound
          || curseBoost && target.starTalentBattle.difuExtraCurseRound !== battle.round)
    ),
  );
  // The mingwang death tether attaches a curse, and the terror on being hit is carried by the curse status itself.
  const nativeCurse = target.statuses.find(status => status.statusId === "deathTether" && status.nativeCurse === true && status.sealResistanceBps > 0);
  const fearOnHit = fearStatus ?? (nativeCurse === undefined ? undefined
    : { sourceId: nativeCurse.sourceId, sourceSkillId: nativeCurse.sourceSkillId, oncePerRound: undefined, chanceBps: undefined });
  const oncePerRound = fearOnHit?.oncePerRound === true;
  const mingwangFearTriggersThisRound = !oncePerRound
    ? collector.events.filter(event => (
      event.type === "StatusApplied"
        && event.round === battle.round
        && event.statusId === "feared"
        && event.sourceId === target.id
        && event.sourceSkillId === fearOnHit?.sourceSkillId
    )).length
    : 0;
  if (
    fearOnHit !== undefined
    && source.side !== target.side
    && (request.damageKind === "physical" || request.damageKind === "magic")
    && mingwangFearTriggersThisRound < (curseBoost ? 4 : 3)
  ) {
    if (oncePerRound && !target.consumeFirstHitFear()) target.starTalentBattle.difuExtraCurseRound = battle.round;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "sect-status",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    // Curse terror reflection is 35% base, multiplied by 1.3 when the attacker is a non-hero such as a summon; the once-per-round curses of sets and star bursts keep their own chance.
    // Mingwang chixiao 3 +10%; biyou 1 +15% when hit by a group spell.
    const curseBonusBps = (curseBoost ? 1_000 : 0)
      + (request.damageKind === "magic" && !isExplicitSingleTargetAttack && hasSupportStarTalentSkill(target, 12034) ? 1_500 : 0);
    const probabilityBps = Math.min(BASIS_POINTS, oncePerRound
      ? (fearOnHit.chanceBps ?? 5_000) + curseBonusBps
      : Math.floor((3_500 + curseBonusBps) * (source.kind === "hero" ? 1 : 1.3)));
    const success = rollBps < probabilityBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "sect-status",
      probabilityBps,
      rollBps,
      success,
      ...(request.hitIndex === undefined ? {} : { hitIndex: request.hitIndex }),
    });
    if (success) {
      applyStatus(
        battle,
        collector,
        request.actionId ?? "round-end",
        target.id,
        source,
        { kind: "status", statusId: "feared", remainingRounds: 2 },
        random,
        rules,
        undefined, fearOnHit.sourceSkillId,
      );
      const curseOwner = battle.findUnit(fearOnHit.sourceId);
      if (curseOwner !== undefined && hasSupportStarTalentSkill(curseOwner, 9551)) {
        // The curse caster also gains rage when downed, keeping the original resolution.
        gainRage(collector, curseOwner, curseOwner.id, 15, request.actionId ?? "round-end", { allowInactive: true });
      }
    }
  }

  const heroBookReviveTriggered = target.kind === "hero" && divineBlessingRollBps !== undefined
    && divineBlessingRollBps < summonDivineBlessingChanceBps;
  let resolvedHealthDamage = healthDamage;
  if (healthDamage >= target.hp && !reviveIgnored && lethalReviveHp === undefined && target.isActive()) {
    const unyieldingLimit = summonSkillValue(target, "unyielding", 1, 3);
    if (unyieldingLimit > 0 && target.unyieldingTriggers < unyieldingLimit) {
      const suppressed = rollSummonChance(battle, collector, random, request.actionId, source.id, target.id,
        "summon.imposing-presence", summonSkillValue(source, "imposing-presence", 3_000, 10_000));
      if (!suppressed) {
        target.unyieldingTriggers += 1;
        refreshSummonStatus(collector, request.actionId ?? "round-end", target, "unyielding", 1);
        resolvedHealthDamage = Math.max(0, target.hp - 1);
      }
    }
    const activeBlessing = allowDivineBlessing
      && (hasDivineBlessing || divineBlessingStatus !== undefined || divineRescueChanceBps > 0);
    const lifeSavingAllowed = unyieldingLimit === 0 && !activeBlessing;
    if (lifeSavingAllowed && resolvedHealthDamage >= target.hp && rollSummonChance(battle, collector, random, request.actionId,
      target.id, target.id, "summon.life-saving", summonSkillValue(target, "life-saving", 3_000, 4_000))) {
      resolvedHealthDamage = Math.max(0, target.hp - 1);
      if (target.hasSummonSkill("soul-revenge")) target.soulBattle.revengeLost = true;
    }
  }
  if (healthDamage >= target.hp && tamingOf(target)) {
    const taming = tamingOf(target)!;
    taming.dragonStacks = 0;
    taming.frenzyStacks = 0;
    taming.frenzyRound = undefined;
    taming.resetRound = battle.round;
  }
  const defeatContext = {
    sourceId: request.sourceId,
    actionId: request.actionId,
    damageTags,
    divineBlessingRollBps,
    divineBlessingChanceBps: summonDivineBlessingChanceBps,
    lethalReviveHp: lethalReviveHp ?? (heroBookReviveTriggered ? target.baseStats.maxHp : undefined),
  };
  if (resolvedHealthDamage >= target.hp
    && tamingAttack && request.damageKind === "physical" && !request.trigger?.startsWith("taming-")
    && hasTaming(target, "struggle") && !hasSneakAttack(source) && !hasTianceAmbush(source) && source.isTargetable()
    && target.lethalOutcome(defeatContext).type !== "revived") {
    const chanceBps = source.kind === "hero" ? 5_000 : BASIS_POINTS;
    if (rollSummonChance(battle, collector, random, request.actionId, target.id, source.id, "taming.struggle", chanceBps)) {
      applyTamingStrike(battle, collector, request.actionId, target, source, "taming-struggle", random, rules);
    }
  }
  const injuryBefore = target.injury;
  const dragonGrudgeReady = bookAttack && source.kind === "summon" && target.kind === "summon"
    && source.side !== target.side && hasSoulSkill(target, "dragon-grudge");
  const resolution = target.applyDamage(resolvedHealthDamage, defeatContext);
  if (!resolution) {
    return null;
  }

  const actualHealthDamage = resolution.hpBefore - resolution.hpAfter;
  const nativeAction = request.actionId ?? "round-end";
  if (resolution.transition?.type === "revived" && blessing) {
    if (blessing.statusId === "deception" && (blessing.uses ?? 0) > 1) {
      target.applyStatusInstance({...blessing,uses:1});
    } else emitStatusRemovals(collector,nativeAction,target.id,target.id,target.removeStatuses(s=>s.statusId===blessing.statusId));
    if (blessing.statusId === "deception") {
      applyStatus(battle,collector,nativeAction,target.id,target,{kind:"status",statusId:"stealthed",remainingRounds:2},random,rules,undefined,blessing.sourceSkillId);
    }
  }
  if (resolution.transition?.type === "downed") {
    emitStatusRemovals(collector,nativeAction,target.id,target.id,target.removeStatuses(s =>
      s.statusId==="moonDomain" || s.statusId==="boundlessDomain" || s.statusId==="heartlessDomain" || s.statusId==="dragonSeaDomain" || s.statusId==="heartLock" ||
      s.statusId==="sealed" && !!s.sourceSkillId?.endsWith("_3407")));
  }
  if (isAttack && actualHealthDamage > 0 && source.id.includes("-xiaotian-dog-") && isHidden(target)
    && rollSummonChance(battle,collector,random,nativeAction,source.id,target.id,"sect-status",7000)) {
    emitStatusRemovals(collector,nativeAction,source.id,target.id,target.removeStatuses(s => s.statusId === "stealthed"),"dispel");
  }
  if (isAttack && target.hasStatus("winterWard") && source.side !== target.side && source.isActive()) {
    const ward = target.statuses.find(status => status.statusId === "winterWard");
    applyStatus(battle, collector, nativeAction, target.id, source,
      { kind: "status", statusId: "speedDown", amountBps: 1500, remainingRounds: 2 }, random, rules, undefined, ward?.sourceSkillId);
  }
  const moonBlessingTriggered = lifeGuardTriggered
    && lifeGuardStatus !== undefined
    && lingyueAbilityKey(lifeGuardStatus?.sourceSkillId ?? "") === "voidGuard"
    && target.isActive();
  if (moonBlessingTriggered) {
    const targetState = target.toState();
    const blessingSource = battle.getUnit(lifeGuardStatus.sourceId).toState();
    const voidGuardEvaluation = evaluateStarTalentLingyue({
      actor: blessingSource,
      talentIds: blessingSource.starTalentIds,
      pageId: blessingSource.starTalentPageId,
      abilityId: "void-guard",
      target: targetState,
      roundNumber: battle.round,
    });
    const voidGuard: StatusInstance = {
      statusId: "lingyueVoidGuard",
      sourceId: lifeGuardStatus.sourceId,
      remainingRounds: 1,
      damageBonusBps: 1_000 + voidGuardEvaluation.statusDamageBonusBps,
      // Xuhu knockout healing uses the 20% from the in-battle text and the official forum (WEGO setting),
      // not the 50% from the normal status description; yueyou 466's own knockout healing stays at 50%.
      downedRecoveryDamageBonusBps: 2_000,
      forceDownAtRoundEnd: true,
      sourceSkillId: lifeGuardStatus.sourceSkillId,
    };
    target.applyStatusInstance(voidGuard);
    emitStarTalentStatusApplied(collector, request.actionId ?? "round-end", lifeGuardStatus.sourceId, target, voidGuard);
  }
  let summonRuneKillHealAmount = 0;
  if (
    isSummonRuneAttack
    && (request.targetCount ?? 1) === 1
    && actualHealthDamage > 0
    && !target.isActive()
    && source.isActive()
    && sourceSummonRuneEffects?.elementEffect?.element === "earth"
  ) {
    const earthEffect = sourceSummonRuneEffects.elementEffect;
    const probabilityBps = earthEffect.killHealChanceBps;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: source.id,
      targetId: target.id,
      checkId: "summon.rune.earth-kill-heal",
      damageKind: request.damageKind,
      hitIndex: request.hitIndex,
    });
    const success = rollBps < probabilityBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: source.id,
      targetId: target.id,
      checkId: "summon.rune.earth-kill-heal",
      probabilityBps,
      rollBps,
      success,
      ...(request.hitIndex === undefined ? {} : { hitIndex: request.hitIndex }),
    });
    if (success) {
      summonRuneKillHealAmount = Math.min(
        source.level * earthEffect.killHealCapPerLevel,
        Math.floor(actualHealthDamage * earthEffect.killHealMultiplierBps / BASIS_POINTS),
      );
    }
  }
  if (actualHealthDamage > 0) {
    for (const reduction of target.statuses) {
      if (reduction.statusId !== "damageReduction" || reduction.hitsRemaining === undefined) continue;
      if (reduction.hitsRemaining <= 1) {
        emitStatusRemovals(collector, request.actionId ?? "round-end", request.sourceId, target.id,
          target.removeStatuses(status => status.statusId === "damageReduction" && status.sourceSkillId === reduction.sourceSkillId));
      } else target.applyStatusInstance({ ...reduction, hitsRemaining: reduction.hitsRemaining - 1 });
    }
  }
  if (target.runeBattle.damageRound !== battle.round) {
    target.runeBattle.damageRound = battle.round; target.runeBattle.damageTaken = 0;
  }
  target.runeBattle.damageTaken += resolution.transition?.type === "revived"
    ? resolution.hpBefore : Math.max(0, actualHealthDamage);
  if (resolution.transition?.type === "revived") target.runeBattle.revivedRound = battle.round;
  if (actualHealthDamage > 0 && source.side !== target.side) recordWumingHit(battle, target);
  // Only skills whose description says "causes injury" (such as xiuluo zhuihun) cause injury; injury lowers the current max HP.
  // A revive triggered by a lethal hit counts as resolving injury first and then reviving: injury can only press down to just fit the revive HP, never to zero HP after revival.
  const rawInjury = actualHealthDamage > 0 && request.injuryBps !== undefined
    ? Math.floor(actualHealthDamage * request.injuryBps / BASIS_POINTS)
    : 0;
  const injuryAmount = resolution.transition?.type === "revived"
    ? Math.min(rawInjury, Math.max(0, target.baseStats.maxHp - target.injury - target.hp))
    : rawInjury;
  if (injuryAmount > 0) target.addInjury(injuryAmount);
  const injuryResolution = target.injury > injuryBefore ? { before: injuryBefore, after: target.injury } : undefined;
  if (resolution.transition?.type === "downed" || resolution.transition?.type === "ghost" || resolution.transition?.type === "exited") {
    for (const caster of battle.units) {
      const chase = caster.starTalentBattle.fangcunChaseSeal;
      if (chase?.round !== battle.round || chase.targetId !== target.id) continue;
      caster.starTalentBattle.fangcunChaseSeal = undefined;
      const seal = caster.statuses.find(status => status.statusId === "sealed"
        && status.sourceSkillId === "sect_qixing_fangcun_talisman_guard_talisman_focus" && status.sourceId === caster.id);
      if (seal === undefined) continue;
      if (seal.remainingRounds <= 2) emitStatusRemovals(collector, request.actionId ?? "round-end", caster.id, caster.id,
        caster.removeStatuses(status => status.statusId === seal.statusId && status.sourceId === seal.sourceId && status.sourceSkillId === seal.sourceSkillId, 1));
      else caster.applyStatusInstance({ ...seal, remainingRounds: seal.remainingRounds - 2 });
    }
    const prison = target.statuses.find(status => status.statusId === "isolated" && status.remainingRounds === 3
      && status.sourceSkillId === "sect_lingxiao_tiangong_exorcist_seal_land_prison");
    const prisonSource = request.abilityId === "sect_lingxiao_tiangong_exorcist_seal_land_prison"
      ? battle.findUnit(request.sourceId) : prison === undefined ? undefined : battle.findUnit(prison.sourceId);
    if (prisonSource !== undefined) {
      const change = prisonSource.restoreEnergy("sect_lingxiao_tiangong_exorcist_seal_land_prison", 1);
      collector.emit({ type: "EnergyRegenerated", targetId: prisonSource.id, abilityId: "sect_lingxiao_tiangong_exorcist_seal_land_prison",
        amount: change.after - change.before, energyBefore: change.before, energyAfter: change.after, condition: prisonSource.condition });
    }
  }
  if (resolution.transition !== undefined) {
    const removed = target.removeStatuses((status) => (
      status.statusId === "spellMarked"
        || status.statusId === "thunderSoul"
        || status.statusId === "flameSoul"
    ));
    if (source.activeStarBurst(battle.round) === "lingxiao_tiangong/wind_lightning"
      && removed.some(status => status.statusId === "flameSoul" && status.sourceId === source.id)
      || (hasSealStarSkill(source, 8736) || hasSealStarSkill(source, 11218)) && removed.some(status => status.statusId === "spellMarked")) {
      target.starTalentBattle.marksOnDown = { actionId: request.actionId ?? "round-end", marks: removed };
    }
    for (const status of removed) {
      collector.emit({
        type: "StatusRemoved",
        actionId: request.actionId ?? "round-end",
        sourceId: request.sourceId,
        targetId: target.id,
        statusId: status.statusId,
        sourceSkillId: status.sourceSkillId,
      });
    }
    if (resolution.transition.type !== "revived") transferFangcunMarks(battle, collector, request.actionId ?? "round-end", source, target, removed);
  }
  if (
    request.recordSpellMark !== false
    && request.damageKind === "magic"
    && actualHealthDamage > 0
  ) {
    target.recordSpellMarkDamage(actualHealthDamage, request.damageKind);
  }

  const totalDamageBonusBps = setDamageBonusBps
    + summonResultDamageBonusBps
    + swordIntentAbnormalDamageBonusBps
    + tianmoStealthDamageBonusBps
    + qixingCurseDamageBonusBps
    + tianCeRushingDamageBonusBps
    + mowangWillDamageBonusBps
    + towerDamageBonusBps
    + mingwangGhostPetDamageBonusBps;
  const damageBonusSourceCount = [
    setDamageBonusBps,
    summonResultDamageBonusBps,
    swordIntentAbnormalDamageBonusBps,
    tianmoStealthDamageBonusBps,
    qixingCurseDamageBonusBps,
    tianCeRushingDamageBonusBps,
    mowangWillDamageBonusBps,
    towerDamageBonusBps,
    mingwangGhostPetDamageBonusBps,
  ]
    .filter((value) => value !== 0)
    .length;

  const damageTrigger = request.trigger
    ?? (lifeGuardTriggered
      ? "life-guard"
      : lastStandTriggered
        ? "last-stand"
        : swordGuardianTriggered
          ? "sword-guardian"
            : divineBlessingTriggered || towerDevoutTriggered || divineRescueTriggered || heroBookReviveTriggered
            ? "divine-blessing"
            : undefined);
  // Percent reductions share one capped, rounded calculation. Allocate that exact
  // delta proportionally, using cumulative rounding so the displayed parts sum.
  const percentSaved = incomingDamageBoostedAmount - afterPercent;
  const reductionSources: { source: string; amount: number; private: boolean }[] = [];
  let weight = 0;
  let assigned = 0;
  if (percentSaved && combinedBps > 0) {
    for (const entry of reductions) {
      weight += entry.bps;
      const cumulative = Math.round(percentSaved * weight / combinedBps);
      reductionSources.push({ source: entry.source, amount: cumulative - assigned, private: entry.private });
      assigned = cumulative;
    }
  }
  if (tamingShield) reductionSources.push({ source: "驭兽·护盾", amount: afterPercent - unreducedFlatAmount, private: true });
  if (reducedAmount !== unreducedFlatAmount) {
    reductionSources.push({ source: "化龙鼎·厚土", amount: unreducedFlatAmount - reducedAmount, private: true });
  }
  const damageSteps: { stage: string; before: number; after: number }[] = [];
  let previous = baseAmount;
  function step(stage: string, after: number) {
    if (previous !== after) damageSteps.push({ stage, before: previous, after });
    previous = after;
  }
  if (!fixedShare) {
    step("威力修正", skillAdjustedAmount);
    step("修炼", cultivationAdjustedAmount);
    step("技能", resultAdjustedAmount);
    step("驭兽增伤", spellTamingAmount);
    step("法术波动", spellAdjustedAmount);
    step("战斗", battleAdjustedAmount);
    step("受伤加成", incomingDamageBoostedAmount);
    step("减伤", reducedAmount);
    step("驭兽增伤", physicalTamingAmount);
    step("伤害浮动", variedAmount);
    step("修炼固定值", withCultivationFlat);
    step("魂印与星穹", soulBoostedAmount);
    step("业报与符石增伤", Math.floor(runeBoosted));
    step("符石减伤", incomingAmountBeforeSummonRunes);
    step("召唤兽符石增伤", incomingAmountBeforeSummonRunes + summonRuneDamageBonusFlat);
    step("召唤兽符石减伤", incomingAmount);
    step("合纵", incomingAmount + allianceBonus);
    step("阵法与团队", teamAdjustedAmount);
    step("场景", dungeonAdjustedAmount);
    if (!superAbsorb) step("法术吸收", dungeonAdjustedAmount - absorbedElement);
    step("战魂与特殊结算", beforeCritical);
    step("暴击", afterCritical);
    step("格挡值", afterBlock);
    step("召唤兽特殊减伤", beforeSuperAbsorb);
    if (superAbsorb) step("超级法术吸收", beforeLink);
    step("归虚同调", beforeProtection);
  } else {
    previous = beforeProtection;
    reductionSources.length = 0;
  }
  step("保护分担", beforeSealedRune);
  step("金刚·阴", beforeDemonSoulRune);
  step("魔魂·阴", amount);
  step("护盾", amount - shieldAbsorbed);
  step("致死保护", healthDamage);
  step("保命或不屈", resolvedHealthDamage);
  const damageEvent = collector.emit({
    type: "DamageApplied",
    actionId: request.actionId,
    ...(request.abilityId ? { abilityId: request.abilityId } : {}),
    sourceId: request.sourceId,
    targetId: target.id,
    damageKind: request.damageKind,
    damageOrigin: damageOriginOf(request),
    amount: healthDamage,
    ...(request.element ? { element: request.element } : {}),
    ...(absorbedElement ? { absorbedElement } : {}),
    ...(damageSteps.length ? { damageSteps } : {}),
    ...(reductionSources.length ? { reductionSources } : {}),
    ...(runeDamageBonusBps || runeReductionBps ? { runeDamageBonusBps, runeReductionBps } : {}),
    ...(runeDamageBonusFlat ? { runeDamageBonusFlat } : {}),
    ...(summonRuneDamageBonusFlat === 0 ? {} : { summonRuneDamageBonusFlat }),
    ...(summonRuneReductionBps === 0 ? {} : { summonRuneReductionBps }),
    hpBefore: resolution.hpBefore,
    hpAfter: resolution.hpAfter,
    attackerPower,
    defenderGuard,
    basePower: request.basePower,
    varianceBps,
    preVarianceAmount,
    hitIndex: request.hitIndex,
    ...(isMitigated && !fixedShare ? {
      damageStages: {
        base: baseAmount, skill: skillAdjustedAmount, cultivation: cultivationAdjustedAmount,
        skillResultBonusBps: resultDamageBonusBps, skillResult: resultAdjustedAmount,
        ...(spellFluctuationBps === undefined ? {} : { spellFluctuationBps }),
        ...(request.damageKind === "magic" ? { spellAdjustedAmount } : {}),
        battleBonusBps: battleDamageBonusBps, battle: battleAdjustedAmount,
        incomingBonusBps: incomingDamageBonusBps, incoming: incomingDamageBoostedAmount,
        reductionBps: damageReductionBps, reduced: reducedAmount,
      },
    } : {}),
    ...(temporaryAttackBonusBps === 0 ? {} : { temporaryAttackBonusBps }),
    ...(judgmentDamageBonusBps === 0 ? {} : { judgmentDamageBonusBps }),
    ...(characterModifiers.outgoing === 0 ? {} : { characterDamageModifierBps: characterModifiers.outgoing }),
    ...(damageMultiplierBps === BASIS_POINTS ? {} : { damageMultiplierBps }),
    ...(damageReductionBps === 0 ? {} : { damageReductionBps }),
    ...(bloodDevourIgnoreReductionBps + cloudPierceIgnoreReductionBps === 0 ? {}
      : { damageIgnoreReductionBps: bloodDevourIgnoreReductionBps + cloudPierceIgnoreReductionBps }),
    ...(outgoingDamageReductionBps === 0 ? {} : { outgoingDamageReductionBps }),
    ...(mowangWillIncomingDamageBonusBps === 0 ? {} : { mowangWillIncomingDamageBonusBps }),
    ...(tauntGuardDamageReductionBps === 0 ? {} : { tauntGuardDamageReductionBps }),
    ...(totalDamageBonusBps === 0 && nonCriticalFirstHitBonusBps === 0
      ? {}
      : {
          ...(setDamageBonusBps === 0 ? {} : { setDamageBonusBps }),
          ...(summonResultDamageBonusBps === 0 ? {} : { summonDamageBonusBps: summonResultDamageBonusBps }),
          ...(swordIntentAbnormalDamageBonusBps === 0 ? {} : { swordIntentDamageBonusBps: swordIntentAbnormalDamageBonusBps }),
          ...(tianmoStealthDamageBonusBps === 0 ? {} : { tianmoStealthDamageBonusBps }),
          ...(qixingCurseDamageBonusBps === 0 ? {} : { qixingCurseDamageBonusBps }),
          ...(tianCeRushingDamageBonusBps === 0 ? {} : { tianCeRushingDamageBonusBps }),
          ...(mowangWillDamageBonusBps === 0 ? {} : { mowangWillDamageBonusBps }),
          ...(towerDamageBonusBps === 0 ? {} : { towerDamageBonusBps }),
          ...(damageBonusSourceCount <= 1
            ? { damageBonusBps: totalDamageBonusBps + nonCriticalFirstHitBonusBps }
            : {}),
          ...(nonCriticalFirstHitBonusBps === 0 ? {} : { firstHitDamageBonusBps: nonCriticalFirstHitBonusBps }),
        }),
    ...(soulDamageBonus === 0 ? {} : { soulDamageBonus }),
    ...(primaryTargetDamageBonusBps === 0 ? {} : { primaryTargetDamageBonusBps }),
    ...(defenseIgnoreBps === 0 ? {} : { defenseIgnoreBps }),
    ...(equipmentSurgeBonusBps === 0 ? {} : { equipmentSurgeBonusBps }),
    ...(equipmentReductionBps === 0 ? {} : { equipmentReductionBps }),
    ...(damageTags.length === 0 ? {} : { damageTags }),
    ...(shieldAbsorbed === 0 ? {} : { shieldAbsorbed }),
    ...(damageTrigger === undefined ? {} : { trigger: damageTrigger }),
    ...(injuryResolution === undefined
      ? {}
      : {
          injuryApplied: injuryResolution.after - injuryResolution.before,
          injuryBefore: injuryResolution.before,
          injuryAfter: injuryResolution.after,
        }),
    ...(critical ? { critical: true, criticalMultiplierBps } : {}),
    ...(cultivationAdjustment === undefined || cultivationAdjustment.delta === 0
      ? {}
      : {
          cultivationDelta: cultivationAdjustment.delta,
          cultivationMultiplierBps: cultivationAdjustment.multiplierBps,
          ...(cultivationAdjustment.flatBonus === 0
            ? {}
            : { cultivationFlatBonus: cultivationAdjustment.flatBonus }),
        }),
  });
  if (immortalityTriggered) {
    const phase = target.applyStatus({
      kind: "status",
      statusId: "setImmortalityPhase",
      remainingRounds: 1,
    }, target.id);
    collector.emit({
      type: "StatusApplied",
      actionId: request.actionId ?? "round-end",
      sourceId: target.id,
      targetId: target.id,
      statusId: phase.statusId,
      remainingRounds: phase.remainingRounds,
    });
  }
  // Downed, ghost, exit, or life-saving revive events are recorded right after the lethal damage event; later lifesteal, fate follow-up damage, and so on
  // land after it in actual order, so neither playback nor event reconciliation sees the revived unit before the revive.
  if (resolution.transition) {
    const pomeloRevived = resolution.transition.type === "revived" && pomelo && divineBlessingRollBps !== undefined
      && divineBlessingRollBps < summonDivineBlessingChanceBps && lethalReviveHp === undefined;
    emitDefeatTransition(
      target,
      resolution.transition,
      damageEvent.eventId,
      collector,
      request.actionId ?? "round-end",
      divineBlessingStatus?.sourceId ?? request.sourceId,
      pomeloRevived ? "pomelo-rebirth" : undefined,
    );
    if (pomeloRevived) {
      applyStatus(battle, collector, nativeAction, target.id, target, {
        kind: "status", statusId: "shield", remainingRounds: 2, amount: Math.floor(target.baseStats.maxHp * 0.4),
      }, random, rules, undefined, "pomelo-rebirth");
    }
    resolveStarKnockout(battle, collector, request.actionId ?? "round-end", source, target, random);
  }
  resolveRecoil(battle, collector, request, source, target, actualHealthDamage, random, rules);

  if (actualHealthDamage > 0 && target.isActive()) {
    const snake = target.statuses.find(status => status.statusId === "formationSkill" && status.firstDamageRecovery);
    if (snake?.statusId === "formationSkill") {
      const { firstDamageRecovery: _used, ...remaining } = snake;
      target.applyStatusInstance(remaining);
      const recovery = Math.floor(target.baseStats.maxHp / 10);
      applyResolvedHeal(collector, request.actionId ?? "round-end", snake.sourceId, target, recovery, recovery);
    }
  }
  triggerWarSoulTrueBody(battle, collector, request.actionId ?? "round-end", target);

  // The following post-damage effects (knockout healing, xuandun lifesteal, damage-to-healing) resolve after the damage event and the downed/revive events,
  // so event order matches the actual HP changes.
  const targetWasDownedByVoidGuardSource = sourceVoidGuardStatus !== undefined
    && source.side !== target.side
    && (resolution.transition?.type === "downed"
      || resolution.transition?.type === "ghost"
      || resolution.transition?.type === "exited");
  if (targetWasDownedByVoidGuardSource && source.isActive()) {
    const recoveryAmount = Math.floor(actualHealthDamage * sourceVoidGuardStatus.downedRecoveryDamageBonusBps / BASIS_POINTS);
    if (recoveryAmount > 0) {
      applyHeal(battle, collector, request.actionId ?? "round-end", source.id, source, recoveryAmount, rules, 0, random);
    }
    source.applyStatusInstance({ ...sourceVoidGuardStatus, triggeredDowned: true });
  }
  // Yueyou 466: after the holder knocks out an enemy with an active attack, restores 50% of the actual HP lost and enters
  // protection 475. Only lifeGuard from the lingyue yueyou source is recognized, so same-name statuses such as pansi husheng
  // are not pulled into the yueyou lifecycle; protection is written through the shared status entry, keeping the source skill and events.
  const sourceLingyueLifeGuard = source.statuses.find((status): status is Extract<StatusInstance, { statusId: "lifeGuard" }> => (
    status.statusId === "lifeGuard"
      && !isGhostCreature(source)
      && lingyueAbilityKey(status.sourceSkillId ?? "") === "voidGuard"
  ));
  const targetWasDefeatedByLingyueMoonBlessing = sourceLingyueLifeGuard !== undefined
    && isAttack
    && source.side !== target.side
    && (resolution.transition?.type === "downed"
      || resolution.transition?.type === "ghost"
      || resolution.transition?.type === "exited");
  if (targetWasDefeatedByLingyueMoonBlessing && source.isActive()) {
    const recoveryAmount = Math.floor(actualHealthDamage * 5_000 / BASIS_POINTS);
    if (recoveryAmount > 0) {
      applyHeal(battle, collector, request.actionId ?? "round-end", source.id, source, recoveryAmount, rules, 0, random);
    }
    applyStatus(
      battle,
      collector,
      request.actionId ?? "round-end",
      source.id,
      source,
      { kind: "status", statusId: "lingyueProtection", remainingRounds: 1 },
      random,
      rules,
      undefined,
      sourceLingyueLifeGuard.sourceSkillId,
    );
  }
  // The "restores 25% of damage dealt" of 13146 belongs to the attacker holding xuandun; it is not healing for the target
  // protected by xuandun after being hit. With guwu, the same heal also restores injury.
  const shieldGuardHealingAmount = sourceShieldGuardStatus !== undefined
    && sourceShieldGuardStatus.damageToHealingBps > 0
    && source.isActive()
    && source.side !== target.side
    && actualHealthDamage > 0
    ? Math.floor(actualHealthDamage * sourceShieldGuardStatus.damageToHealingBps / BASIS_POINTS)
    : 0;
  if (shieldGuardHealingAmount > 0) {
    applyHeal(
      battle,
      collector,
      request.actionId ?? "round-end",
      source.id,
      source,
      shieldGuardHealingAmount,
      rules,
      0,
      random,
      sourceShieldGuardStatus?.alsoRecoverInjury ? shieldGuardHealingAmount : 0,
    );
  }
  const cashoutRound = target.starTalentBattle.putuoCashoutDamageConversionRound;
  const cashoutCount = target.starTalentBattle.putuoCashoutDamageConversionsThisRound ?? 0;
  if (cashoutRound === battle.round && cashoutCount < 2 && actualHealthDamage > 0 && target.isActive()) {
    // The "first two hits convert to healing" of 11500 returns the actual resolved damage, capped at level x 10 per hit.
    // The source text does not say whether it uses the value before reduction; WEGO uses actual HP lost to avoid inflating the healing.
    const cashoutAmount = Math.min(
      actualHealthDamage,
      Math.max(0, target.level * 10),
    );
    target.starTalentBattle.putuoCashoutDamageConversionsThisRound = cashoutCount + 1;
    if (cashoutAmount > 0) {
      applyHeal(
        battle,
        collector,
        request.actionId ?? "round-end",
        target.id,
        target,
        cashoutAmount,
        rules,
        0,
        random,
        0,
        undefined,
        { sourceAbilityId: "star-talent.11500" as AbilityId },
      );
    }
  }
  // Low-HP douzhuan must be checked right after each real DamageApplied event lands; it cannot rely on
  // whether the target happens to have a later star talent post-action.
  applyStarTalentPhysicalAfterIncomingDamage(
    battle,
    collector,
    damageEvent as StarTalentDamageEvent,
    random,
    rules,
  );
  // The mingwang path death tether is checked only when an enemy active attack actually causes HP loss and the target survives;
  // counters, reflected damage, damage over time, and knockouts do not enter this after-hit, to avoid recursive triggers.
  if (isAttack && actualHealthDamage > 0 && target.isActive() && source.isActive() && source.side !== target.side) {
    applyNativeDeathTetherAfterHit(
      battle,
      collector,
      request.actionId!,
      target,
      source,
      request.damageKind,
      random,
      rules,
    );
  }
  // Mingwang chixiao 2: when HP falls below 30% after a hit, the attacker gets terror for two rounds, once per round.
  if (isAttack && actualHealthDamage > 0 && target.isActive() && source.isActive() && source.side !== target.side
    && target.hp * BASIS_POINTS < target.baseStats.maxHp * 3_000 && target.starTalentBattle.difuLowHpFearRound !== battle.round
    && hasSupportStarTalentSkill(target, 12083)) {
    target.starTalentBattle.difuLowHpFearRound = battle.round;
    applyStatus(battle, collector, request.actionId!, target.id, source,
      { kind: "status", statusId: "feared", remainingRounds: 2 }, random, rules, undefined, "star-talent.12083");
  }
  applyMingwangHeavyHitCurse(
    battle,
    collector,
    damageEvent as StarTalentDamageEvent,
    random,
    rules,
  );

  if (summonRuneKillHealAmount > 0 && source.isActive()) {
    applyHeal(
      battle,
      collector,
      request.actionId ?? "round-end",
      source.id,
      source,
      summonRuneKillHealAmount,
      rules,
      0,
      random,
    );
  }

  if (runeAttack && actualHealthDamage > 0 && target.isActive()) {
    const execute = source.runeDestinyId === "rakshasa-yang" && target.hp * 100 < target.baseStats.maxHp * 5;
    const demon = source.runeDestinyId === "demon-soul-yang" && collector.primaryTargetId === target.id
      && source.runeBattle.demonSoulRound !== battle.round;
    if ((execute || demon) && rollRuneDestiny(battle, collector, random, request.actionId, source, target,
      execute ? 4000 : 1000, request.hitIndex)) {
      if (demon) source.runeBattle.demonSoulRound = battle.round;
      applyDamage(battle, collector, { sourceId: source.id, targetId: target.id, actionId: request.actionId,
        damageKind: "direct", basePower: execute ? target.hp : Math.min(target.level * 3, Math.floor(target.hp * 0.1)),
        trigger: "rune-destiny" }, random, rules);
    }
  }

  if (isAttack && request.damageKind === "physical" && healthDamage > 0 && target.isActive()
    && source.side !== target.side && source.hasTowerMechanic("bleeding-strike")) {
    const bleed: StatusInstance = {
      statusId: "towerBleeding", sourceId: source.id, remainingRounds: 3,
      damage: Math.max(1, source.level * 4),
    };
    target.applyStatusInstance(bleed);
    emitTowerStatusApplied(collector, request.actionId ?? "round-end", source.id, target, bleed);
  }

  // Thief retaliation: every damage the thief deals with its own active action grants permission, physical or magic alike (thieves of healing sects only cast fixed damage).
  const thiefActiveDamage = request.actionId !== undefined && request.trigger === undefined;
  if (
    thiefActiveDamage
    && source.side !== target.side
    && source.hasTowerMechanic("thief-reprisal")
    && !target.statuses.some((status) => (
      status.statusId === "towerThiefPermit" && status.sourceId === source.id
    ))
  ) {
    const permit: StatusInstance = {
      statusId: "towerThiefPermit",
      sourceId: source.id,
      remainingRounds: 99,
    };
    target.applyStatusInstance(permit);
    collector.emit({
      type: "StatusApplied",
      actionId: request.actionId ?? "round-end",
      sourceId: source.id,
      targetId: target.id,
      statusId: permit.statusId,
      remainingRounds: permit.remainingRounds,
    });
    collector.emit({
      type: "TowerMechanicTriggered",
      actionId: request.actionId ?? "round-end",
      sourceId: source.id,
      targetId: target.id,
      mechanicId: "thief-reprisal",
    });
  }

  if (towerMarkedStatus !== undefined && isAttack) {
    const removed = target.removeStatuses((status) => (
      status.statusId === "towerMarked" && status.sourceId === source.id
    ), 1);
    for (const status of removed) {
      collector.emit({
        type: "StatusRemoved",
        actionId: request.actionId ?? "round-end",
        sourceId: source.id,
        targetId: target.id,
        statusId: status.statusId,
        sourceSkillId: status.sourceSkillId,
      });
    }
  }

  applySoulJourneyDefeatTrigger(
    battle,
    collector,
    request.actionId ?? "round-end",
    target,
    resolution.transition,
    random,
    rules,
  );

  if (resolution.transition?.type === "downed" || resolution.transition?.type === "exited") {
    resolveTowerPuppetExit(battle, collector, target, damageEvent.eventId, request.actionId ?? "round-end");
  }

  if (lifeGuardTriggered && lifeGuardStatus !== undefined) {
    applyHeal(
      battle,
      collector,
      request.actionId ?? "round-end",
      lifeGuardStatus.sourceId,
      target,
      lifeGuardStatus.amount,
      rules,
      0,
      random,
    );
    if (pansiGuardNetStatus !== undefined) {
      const recoveryTalentId = [9653, 9666, 9691, 12104].find((nativeTalentId) => (
        hasSealNativeStarTalent(target, nativeTalentId)
      ));
      if (recoveryTalentId !== undefined) {
        const recoveryEvaluation = evaluateStarTalentSeal({
          actor: target.toState(),
          talentIds: target.toState().starTalentIds,
          pageId: target.toState().starTalentPageId,
          abilityId: request.abilityId ?? "pansi-guard-net",
          target: target.toState(),
          guardNetTriggered: true,
        });
        const recoveryHook = recoveryEvaluation.hooks.find((hook) => (
          hook.event === "pansi-guard-net-extra-recovery"
            || hook.event === "pansi-wange-guard-net-extra-recovery"
        ));
        if (recoveryHook?.amountBps !== undefined && pansiGuardNetLethalDamage > 0) {
          const repeatDivisor = 2 ** Math.max(0, pansiGuardNetTriggerCountBefore);
          const amount = Math.min(
            target.level * (recoveryHook.capPerLevel ?? 8),
            Math.floor(pansiGuardNetLethalDamage * recoveryHook.amountBps / BASIS_POINTS / repeatDivisor),
          );
          if (amount > 0) {
            applyHeal(
              battle,
              collector,
              request.actionId ?? "round-end",
              target.id,
              target,
              amount,
              rules,
              0,
              random,
              amount,
            );
          }
        }
      }
    }
  }

  const canTriggerBoneFlame = isAttack
    && source.side !== target.side
    && boneFlameStatus !== undefined
    && source.isActive()
    && target.isActive();
  if (canTriggerBoneFlame) {
    if (target.hasStatus("poison")) {
      applyPoisonDetonation(
        battle,
        collector,
        request.actionId ?? "round-end",
        request.sourceId,
        target,
        random,
        rules,
      );
    }

    const probabilityBps = clamp(boneFlameStatus.poisonChanceBps, 0, BASIS_POINTS);
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: request.actionId,
      sourceId: request.sourceId,
      targetId: target.id,
      checkId: "sect-status",
    });
    const success = rollBps < probabilityBps;
    collector.emit({
      type: "ChanceRolled",
      actionId: request.actionId,
      sourceId: request.sourceId,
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
        request.actionId ?? "round-end",
        request.sourceId,
        target,
        {
          kind: "status",
          statusId: "poison",
          remainingRounds: boneFlameStatus.poisonRemainingRounds,
          amount: boneFlameStatus.poisonDamage,
        },
        random,
        rules,
        undefined, boneFlameStatus.sourceSkillId,
      );
    }
  }

  const venomWard = target.statuses.find(status => status.statusId === "venomArmor" || status.statusId === "venomWard");
  if (actualHealthDamage > 0 && venomWard) {
    const statusActionId = request.actionId ?? "round-end";
    if (source !== target && source.isActive()
      && (venomWard.statusId === "venomArmor" || request.damageKind === "physical" || request.damageKind === "magic")) {
      applyStatus(
        battle,
        collector,
        statusActionId,
        target.id,
        source,
        { kind: "status", statusId: "poison", poisonKind: "plant", remainingRounds: 2, amount: 200 },
        random,
        rules,
        undefined, venomWard.sourceSkillId,
      );
    }

    if (resolution.transition?.type === "downed" && venomWard.statusId === "venomArmor") {
      emitStatusRemovals(collector, statusActionId, target.id, target.id,
        target.removeStatuses(status => status.statusId === "venomArmor"));
      applyStatus(
        battle,
        collector,
        statusActionId,
        target.id,
        target,
        { kind: "status", statusId: "stealthed", remainingRounds: 2 },
        random,
        rules,
        undefined, venomWard.sourceSkillId,
      );
    }
  }

  // Reflection from thorn ward and spell counter: the reflection itself is fixed damage, so it does not trigger reflection again.
  const thornWard = request.damageKind !== "direct" && request.damageKind !== "poison"
    ? target.statuses.find((status): status is Extract<StatusInstance, { statusId: "thornWard" }> => (
        status.statusId === "thornWard"
          && (status.damageKind === undefined || status.damageKind === request.damageKind)
      ))
    : undefined;
  if (
    thornWard !== undefined
    && source.side !== target.side
    && !hasSneakAttack(source)
    && actualHealthDamage > 0
    && source.id !== target.id
    && source.isTargetable()
  ) {
    const maximumAmount = thornWard.maximumPerAttackerLevel === undefined ? undefined
      : source.level * thornWard.maximumPerAttackerLevel;
    const reflected = Math.min(Math.floor(actualHealthDamage * thornWard.reflectBps / BASIS_POINTS), maximumAmount ?? Infinity);
    if (reflected > 0) {
      applyDamage(battle, collector, {
        actionId: request.actionId,
        sourceId: target.id,
        targetId: source.id,
        damageKind: "direct",
        basePower: reflected,
        ...(maximumAmount === undefined ? {} : { maximumAmount }),
        trigger: "thorn-ward",
      }, random, rules);
    }
  }

  // Hualongding heavenly punishment: non-selected targets of a group spell have 30% chance not to gain rage from the damage.
  const gainsRage = !fiendSpell && actualHealthDamage > 0 && target.rageMode === "normal";
  const heavenPunished = gainsRage && request.damageKind === "magic" && request.isPrimaryTarget === false
    && request.trigger === undefined && source.side !== target.side && hasSoulSkill(source, "heaven-punish")
    && isGroupMagicAbility(request.abilityId === undefined ? undefined : getAbility(request.abilityId))
    && rollSummonChance(battle, collector, random, request.actionId, source.id, target.id, "soul.heaven-punish",
      SOUL_SKILL.heavenPunishChanceBps, request.hitIndex);
  if (gainsRage && !heavenPunished) {
    const baseRageGain = Math.min(20, Math.max(1, Math.floor(
      60 * actualHealthDamage / Math.max(1, target.baseStats.maxHp),
    )));
    // Fury only amplifies rage "gained from damage"; other sources are unaffected.
    const rageGainMultiplierBps = Math.floor((equipmentPassivesOf(target).rageGainMultiplierBps ?? BASIS_POINTS)
      * (BASIS_POINTS + (traitOf(target).hitRageBps ?? 0)) / BASIS_POINTS);
    const rageGain = rageGainMultiplierBps === BASIS_POINTS
      ? baseRageGain
      : Math.floor(baseRageGain * rageGainMultiplierBps / BASIS_POINTS);
    const rageChange = target.restoreRage(rageGain, { allowInactive: !clearsRageOnKnockdown(target.kind) });
    if (rageChange.after > rageChange.before) {
      collector.emit({
        type: "RageGained",
        sourceId: request.sourceId,
        targetId: target.id,
        amount: rageChange.after - rageChange.before,
        rageBefore: rageChange.before,
        rageAfter: rageChange.after,
      });
    }
  }

  if (actualHealthDamage > 0) {
    wakeFromLightSleep(collector, request.actionId ?? "round-end", request.sourceId, target);
    applyLingerBloodline(battle, collector, request.actionId ?? "round-end", target, rules);
  }

  const superDrain = source.hasSummonSkill("mhxy-super-lifesteal") && source.side !== target.side && request.damageKind === "physical";
  const summonLifestealBps = superDrain ? 3_000 : source.side !== target.side && isMeleePhysical(request, source)
    ? meleeLifestealBps(source) || undefined
    : undefined;
  const explicitSourceHealBps = resolution.transition
    ? request.sourceHealOnDefeatBps ?? request.sourceHealBps
    : request.sourceHealBps;
  // Divine weapon lifesteal: hero physical or magic damage on an enemy, each with its own trait; the physical one adds to
  // transformation-card lifesteal, neither adds to a skill's own drain.
  const divineLifestealBps = source.kind !== "hero" || source.side === target.side ? undefined
    : request.damageKind === "physical" ? sourcePassives.divinePhysicalLifestealBps
      : request.damageKind === "magic" ? sourcePassives.divineMagicLifestealBps : undefined;
  const lifestealBps = summonLifestealBps === undefined && divineLifestealBps === undefined
    ? undefined : (summonLifestealBps ?? 0) + (divineLifestealBps ?? 0);
  const sourceHealBps = explicitSourceHealBps ?? lifestealBps;
  const healSource = explicitSourceHealBps === undefined && lifestealBps !== undefined
    ? "lifesteal" as const
    : undefined;
  // Ghost spirit: attacking a ghost creature cannot lifesteal.
  if (sourceHealBps !== undefined && actualHealthDamage > 0 && !isGhostCreature(target)) {
    const recoveryTarget = request.sourceHealTarget === "lowestAlly"
      ? battle.unitsOn(source.side)
        .filter((unit) => unit.isActive())
        .sort((left, right) => left.hp - right.hp || left.id.localeCompare(right.id))[0]
        ?? source
      : source;
    const recovery = Math.floor(actualHealthDamage * Math.max(0, sourceHealBps) / BASIS_POINTS);
    const missingHp = Math.max(0, recoveryTarget.baseStats.maxHp - recoveryTarget.injury - recoveryTarget.hp);
    applyHeal(
      battle,
      collector,
      request.actionId ?? "round-end",
      request.sourceId,
      recoveryTarget,
      recovery,
      rules,
      0,
      random,
      Math.floor(actualHealthDamage * Math.max(0, (resolution.transition
        ? request.sourceHealInjuryOnDefeatBps ?? request.sourceHealInjuryBps
        : request.sourceHealInjuryBps) ?? 0) / BASIS_POINTS),
      healSource,
    );
    if (superDrain && healSource === "lifesteal" && source.isActive() && recovery >= missingHp + 2) {
      applyStatus(battle, collector, request.actionId ?? "round-end", source.id, source, {
        kind: "status", statusId: "shield", remainingRounds: 2, amount: Math.floor((recovery - missingHp) / 2),
      }, random, rules, undefined, "mhxy-super-lifesteal");
    }
    if (recoveryTarget.id !== source.id && request.abilityId === "sect_zhenyuan_wuzhuang_sword_intent_smoke_reversal"
      && sourceStarTalent.rules.some(rule => starTalentEffectId(rule.nativeTalentId) === 9258 || starTalentEffectId(rule.nativeTalentId) === 9271)
      && countHeroesOnPath(battle, source.side, "zhenyuan_wuzhuang", "sword_intent") === 1) {
      applyHeal(battle, collector, request.actionId ?? "round-end", source.id, source,
        Math.floor(actualHealthDamage * Math.max(0, sourceHealBps) / BASIS_POINTS), rules, 0, random);
    }
  }

  if (resolution.transition) {
    if (dragonGrudgeReady && source.isActive() && ["downed", "ghost", "exited"].includes(resolution.transition.type)) {
      applyStatus(battle, collector, request.actionId ?? "round-end", target.id, source, {
        kind: "status", statusId: "soulGrudge", remainingRounds: 2, activeFromRound: battle.round + 1,
      }, random, rules, undefined, "soul-dragon-grudge");
    }
    const rushing = source.statuses.find(status => status.statusId === "rushing");
    // Qianli benxi only counts knockouts from active damage; kills from passive damage such as round-end status resolution do not add stacks.
    if (source.side !== target.side && source.isActive() && rushing
      && damageOriginOf(request) === "active"
      && request.abilityId !== "soul_tiance_thousand-mile-charge"
      && ["downed", "ghost", "exited"].includes(resolution.transition.type)) {
      source.addRushingDefeats(1);
      applyStatus(battle, collector, request.actionId ?? "round-end", source.id, source, {
        kind: "status", statusId: "rushing", remainingRounds: rushing.remainingRounds,
        stacks: source.rushingStacks, damageBonusBps: source.rushingDamageBonusBps,
      }, random, rules, undefined, rushing.sourceSkillId ?? "soul_tiance_thousand-mile-charge");
    }
    applyPutuoLotusTransferOnDefeat(
      battle,
      collector,
      request.actionId ?? "round-end",
      target,
      resolution.transition,
      random,
      rules,
    );
    applyPutuoRadianceDefeatRage(battle, collector, request.actionId ?? "round-end", source, target, resolution.transition);
    if (resolution.transition.type === "exited") {
      applySummonAid(battle, collector, request.actionId ?? "round-end", target, random);
    }
    if (
      target.kind === "hero"
      && (resolution.transition.type === "downed" || resolution.transition.type === "exited")
    ) {
      applyXiaFury(battle, collector, request.actionId ?? "round-end", target, random, rules);
    }
    const knockdownRage = traitOf(source).knockdownRage ?? 0;
    if (knockdownRage > 0 && source.side !== target.side && source.isActive()) {
      gainRage(collector, source, source.id, knockdownRage, request.actionId);
    }
  }
  if (!request.frenzyHandledByGroup && !frenzyTriggered && isFrenzyAttack && source.side !== target.side && !target.isActive()) {
    applyFrenzy(battle, collector, request.actionId, source, target.id, true, random, request.hitIndex);
  }
  if (request.trigger === "counterattack" && source.isActive() && target.isTargetable() && hasTaming(source, "counter")) {
    const defending = collector.events.some(event => event.type === "ActionStarted" && event.actorId === source.id && event.abilityId === "defend");
    if (rollSummonChance(battle, collector, random, request.actionId, source.id, target.id, "taming.counter", defending ? 1_000 : 6_000)) {
      applyTamingStrike(battle, collector, request.actionId, source, target, "taming-counter", random, rules);
    }
  }
  if (bookAttack || ["taming-chain", "taming-agility", "taming-victory"].includes(request.trigger ?? "")) {
    applySummonOnHit(battle, collector, request, source, target, actualHealthDamage, random, rules);
  }
  if (bookAttack) {
    applySoulSkillsOnHit(battle, collector, request, source, target, actualHealthDamage, isAttack, random, rules);
    if (request.soulSilenceResolved !== true) applySoulStealOnHit(battle, collector, request, source, target, random);
  }
  if (isAttack) {
    applySoulCounterAttack(battle, collector, request, source, target, random, rules);
  }
  if (request.damageKind === "physical" && (isAttack || request.trigger === "counterattack" || request.trigger === "pursuit")) {
    applySummonDistantStrike(battle, collector, request, source, target, random, rules);
  }
  return { ...resolution, critical };
}


/** Frenzy: damage taken +20% (official: entering frenzy by using zuisheng mengsi raises damage result taken by 20%). */
const FRENZY_INCOMING_DAMAGE_BONUS_BPS = 2_000;
const TOWER_DEVOUT_REVIVE_CHANCE_BPS = 3_000;

/** Tiger heals once per action from actual enemy HP loss. */
export function resolveFormationAfterAction(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit): void {
  const events = collector.events.filter(event => "actionId" in event && event.actionId === actionId);
  const tiger = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "formationSkill" }> => (
    status.statusId === "formationSkill" && (status.damageToLowestHealBps ?? 0) > 0));
  if (tiger === undefined) return;
  const dealt = events.reduce((total, event) => event.type === "DamageApplied" && event.sourceId === actor.id
    && battle.findUnit(event.targetId)?.side !== actor.side ? total + Math.max(0, event.hpBefore - event.hpAfter) : total, 0);
  const amount = Math.floor(dealt * tiger.damageToLowestHealBps! / BASIS_POINTS);
  const lowest = battle.unitsOn(actor.side).filter(unit => unit.isActive())
    .sort((left, right) => left.hp - right.hp)[0];
  // Healing by damage is lifesteal and benefits from the recipient's healing received effects.
  if (amount > 0 && lowest !== undefined) {
    const healingReceivedBps = healingReceivedBpsOf(lowest);
    applyResolvedHeal(collector, actionId, actor.id, lowest, withHealingReceived(amount, healingReceivedBps), amount,
      undefined, undefined, healingReceivedBps);
  }
}

/**
 * Damage modifiers from formation positions, pet bonuses, leader, formation skill statuses, and
 * formation counters; they apply only between opposing sides. Range effects roll once per damage;
 * "physical and magic" effects apply only to physical and magic damage, and flat values add after multipliers.
 */
function applyTeamDamageModifiers(
  battle: Battle,
  source: BattleUnit,
  target: BattleUnit,
  request: DamageRequest,
  amount: number,
  random: RandomSource,
  withoutBonus: (bps: number) => number,
): number {
  if (source.side === target.side) return amount;
  const sourceTeam = source.teamModifiers;
  const targetTeam = target.teamModifiers;
  const physicalMagic = request.damageKind === "physical" || request.damageKind === "magic";
  const roll = (range: [number, number] | undefined, checkId: `formation.${string}`): number => range === undefined ? 0
    : range[0] + Math.floor(readRoll(random, { round: battle.round, actionId: request.actionId, sourceId: source.id,
      targetId: target.id, checkId, damageKind: request.damageKind, hitIndex: request.hitIndex }) * (range[1] - range[0] + 1) / BASIS_POINTS);
  const statusBps = (unit: BattleUnit, key: "damageDealtBps" | "damageTakenBps"): number => unit.statuses.reduce(
    (total, status) => status.statusId === "formationSkill" ? total + (status[key] ?? 0) : total, 0);
  const speedGapBonus = (unit: BattleUnit, opponent: BattleUnit): number => {
    const rest = unit.statuses.find(status => status.statusId === "formationSkill" && status.speedGapCapBps);
    if (rest?.statusId !== "formationSkill" || !rest.speedGapCapBps) return 0;
    const faster = opponent.effectiveStats().speed;
    const gap = faster - unit.effectiveStats().speed;
    // WEGO interpolation. The official description only specifies the direction.
    return gap > 0 ? Math.min(rest.speedGapCapBps, Math.floor(gap * BASIS_POINTS / faster)) : 0;
  };
  const bps = BASIS_POINTS + withoutBonus(
    speedGapBonus(source, target) - speedGapBonus(target, source)
    + (sourceTeam?.damageDealtBps ?? 0) + roll(sourceTeam?.damageDealtRangeBps, "formation.damage-dealt")
    + (physicalMagic ? sourceTeam?.physicalMagicDamageBps ?? 0 : 0)
    + (request.damageKind === "physical" ? (sourceTeam?.physicalDamageBps ?? 0) + (targetTeam?.physicalDamageTakenBps ?? 0) : 0)
    + (request.damageKind === "magic" ? (sourceTeam?.magicDamageBps ?? 0) + roll(sourceTeam?.magicDamageRangeBps, "formation.magic-fluctuation") : 0)
    // Only fixed attacks benefit. Transfers, reflected damage and healing reversal are passive.
    + (request.damageKind === "direct" && damageOriginOf(request) === "active" ? sourceTeam?.fixedDamageBps ?? 0 : 0)
    + (targetTeam?.damageTakenBps ?? 0) + roll(targetTeam?.damageTakenRangeBps, "formation.damage-taken")
    + (physicalMagic ? targetTeam?.physicalMagicDamageTakenBps ?? 0 : 0)
    + statusBps(source, "damageDealtBps") + statusBps(target, "damageTakenBps"))
    + formationRestraintBps(sourceTeam?.formationId, targetTeam?.formationId);
  const flat = physicalMagic && amount > 0
    ? (sourceTeam?.physicalMagicFlatDamage ?? 0) + (targetTeam?.physicalMagicFlatDamageTaken ?? 0) : 0;
  return Math.max(0, Math.floor(amount * Math.max(0, bps) / BASIS_POINTS) + flat);
}

// ---------------------------------------------------------------------------
// Hualongding soul skills (native 04252, soul skills 6500-6526). Value sources and WEGO settings are in soul-skills.ts.
// ---------------------------------------------------------------------------

function containsMagicDamage(effect: AbilityEffect | undefined): boolean {
  if (!effect) return false;
  return (effect.kind === "damage" || effect.kind === "multiDamage") && effect.damageKind === "magic"
    || effect.kind === "sequence" && effect.effects.some(containsMagicDamage);
}

/** Group spell attack: multi-target, against enemies, magic damage; group physical skills do not count. */
export function isGroupMagicAbility(ability: AbilityDefinition | undefined): boolean {
  return ability !== undefined && ability.targetSide === "enemy" && ability.maximumTargets > 1
    && ability.tags.includes("spell") && containsMagicDamage(ability.effect);
}

/** HP restored after the guard net keeps the unit alive: ruying suixing level x 8 (WEGO setting, on the scale of the same sect star talent's "at most level x 8"). */
const PANSI_GUARD_NET_HP_PER_LEVEL = 8;

function pansiGuardNetHp(target: BattleUnit): number {
  const slot = sectGuardNetSlot("pansi_ling");
  const level = slot !== undefined && target.sectSkillLevels !== undefined
    ? target.sectSkillLevels[slot] ?? 0
    : unitSkillLevel(target);
  return Math.max(1, level * PANSI_GUARD_NET_HP_PER_LEVEL);
}

// WEGO approximation: a uniform normal band and a tapering upper tail.
function superSpellFluctuationBps(roll: number): number {
  if (roll < 8_500) return 5_000 + Math.floor(roll * 10_000 / 8_500);
  return 15_000 + Math.floor(15_000 * (1 - Math.sqrt((10_000 - roll) / 1_500)));
}
