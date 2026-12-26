import { starTalentEffectId } from "../star-talents";
import { skillCurveScale, unitSkillLevel } from "../skill-level";
import { Battle } from "../battle";
import { isGhostCreature } from "../summon-skills";
import { statusIsDispellable } from "../status-classes";
import { evaluateStarTalentSupport, isYoumingDeathContractAbilityId, WULIANG_LUOHAN_ABILITY_ID } from "../star-talent-support";
import { hasMagicStarTalent } from "../star-talent-magic";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, DamageTag, StatusInstance, UnitId } from "../types";
import { applyManaDamage } from "./damage-reactions";
import { applyDamage } from "./damage";
import { applyEffect, applyTransformationCard } from "./effects";
import { applyCleanse, applyDrain, applyHeal, applyRevive } from "./healing";
import { canReceiveCelestialHealing } from "./rune-destiny";
import { transferWumingAttributeStatuses } from "./sect-wuming";
import { applyWuzhuangLifeBreathWithRegeneration } from "./sect-wuzhuang";
import { type EventCollector, type RandomSource, WALKING_CORPSE_MAX_USES, WUMING_DEFEAT_EVENT_TYPES, oppositeSide, readRoll } from "./shared";
import { skipsHpCost } from "./star-burst";
import { emitStarTalentStatusApplied, hasSealNativeStarTalent } from "./star-talent-seal";
import { hasSealStarSkill } from "../star-talent-seal";
import { markStatus } from "./star-talent-seal-nodes";
import { hasNativeStarTalent, starTalentRoll } from "./star-talent-physical";
import { applyWuliangBlessing, hasSupportStarTalentSkill } from "./star-talent-support";
import { applyStatus, emitDefeatTransition, emitStatusRemovals, isSealTypeStatusId } from "./status";
import { rollSummonChance } from "./summon-skill-effects";
import { applyWalkingCorpseCasterDefensePenalty, summonCorpseMirror, summonNinjaHound, summonSoulClone } from "./summoned-units";
import { canSelectEnemy, findExtraTarget } from "./targets";

/** Isolated: the first damage taken each round rises by 20% (no official value; WEGO setting). */
/** Leijie tianjiang success rate (WEGO setting; the native text gives none). */
const LINGXIAO_TRIBULATION_SUCCESS_BPS = 5_000;
/** Shengsi pan fixed-damage coefficient per level and double chance (WEGO settings). */
const DIFU_JUDGMENT_PER_SKILL_LEVEL = 7;
const DIFU_JUDGMENT_DOUBLE_CHANCE_BPS = 5_000;

/** The wumingu normal-server text only says "temporarily raises attack"; the current value reuses WEGO's existing 30% temporary physical attack. */
const WUMING_TEMPORARY_ATTACK_BONUS_BPS = 3_000;
/** Jimie heals 60% of actual damage on a normal hit, 10 percentage points more on a knockout. */
const WUMING_ANNIHILATION_RECOVERY_BPS = 6_000;
const WUMING_ANNIHILATION_DEFEAT_RECOVERY_BPS = 7_000;
/** The rumeng mifu text only confirms that repeated hits on the same target lower the hit rate; WEGO currently lowers it by 10 percentage points each time (unconfirmed). */
const DREAM_SEAL_BASE_CHANCE_BPS = 5_000;
const DREAM_SEAL_REPEAT_PENALTY_BPS = 1_000;

/**
 * Keep only formula-specific combat behavior here. Catalog entries own labels and
 * source notes; this resolver owns the small set of behaviors that primitives cannot express.
 */
export function applySoulFormula(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  formula: string,
  targets: BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility?: AbilityDefinition,
  transformationCardId?: string,
): void {
  const source = battle.getUnit(sourceId);
  const key = formula;
  // Formula ids are an explicit protocol. Keep ordinary skill ids alongside
  // the four catalog ids where a regular sect skill reuses this resolver, but
  // never accept an arbitrary id that merely happens to share a suffix.
  const is = (...ids: string[]): boolean => ids.includes(key);
  if (is("nascent-front-blade")) {
    for (const target of targets) {
      if (!target.isTargetable()) continue;
      const resolution = applyDamage(battle, collector, {
        actionId, sourceId, targetId: target.id, damageKind: "physical", basePower: 300,
        attackPowerBonusBps: 2_000, targetCount: 1, abilityId: sourceAbility?.id, sourceHealBps: 2_000,
      }, random, rules);
      if (resolution === null || isGhostCreature(target)) continue;
      const mana = source.restoreMp(Math.floor(Math.max(0, resolution.hpBefore - resolution.hpAfter) * 0.2));
      if (mana.after > mana.before) collector.emit({ type: "ManaRestored", actionId, sourceId,
        targetId: sourceId, amount: mana.after - mana.before, mpBefore: mana.before, mpAfter: mana.after });
    }
    return;
  }
  if (is("lingyue-mysterious-shield")) {
    // 6059: three-round ally xuandun with 30% damage reduction including poison; the remaining lanyu-to-healing fields stack from star-talent nodes.
    for (const target of targets) {
      if (!target.isActive()) continue;
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "lingyueShieldGuard",
        remainingRounds: 3,
        damageReductionBps: 3_000,
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("lingyue-jade-branch-heal")) {
    // The recovery amount of 6060 is not published in the offline tables; WEGO setting: 80% of wuliang zhiyu (at max level 560 HP and 96 injury,
    // also with zhiyu's 10% healing bonus), growing on the shared quadratic curve of sect skills. Per the native text it only removes abnormal (negative) statuses.
    const jadeSkillLevel = unitSkillLevel(battle.getUnit(sourceId), sourceAbility?.id);
    for (const target of targets) {
      if (!target.isActive() && !canReceiveCelestialHealing(target, battle.round)) continue;
      applyHeal(battle, collector, actionId, sourceId, target, skillCurveScale(560, jadeSkillLevel), rules, 1_000, random,
        skillCurveScale(96, jadeSkillLevel), undefined, { activeSkillHeal: true });
      applyCleanse(battle, collector, actionId, sourceId, target, "negative", undefined, undefined, [], random);
    }
    return;
  }
  if (is("lingyue-fox-heart")) {
    // 6061: two-round fox heart, damage +20%, ignores 5% of physical/magic defense.
    for (const target of targets) {
      if (!target.isActive()) continue;
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "lingyueFoxHeart",
        remainingRounds: 2,
        damageBonusBps: 2_000,
        defenseIgnoreBps: 500,
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("lingyue-moon-blessing")) {
    // 466 yueyou keeps only one lethal hit; once hit, the damage pipeline turns it into 467 xuhu.
    // A 466 holder enters 475 huyou only after knocking out a target with an active attack; casting yueyou itself
    // must not apply 475 early. The ghost-skill exception is currently handled by the WEGO rule that ghost holders do not accept 466.
    for (const target of targets) {
      if (!target.isActive() || isGhostCreature(target)) continue;
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "lifeGuard",
        remainingRounds: 1,
        amount: 0,
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("lingxiao-tiangong-mind-guard")) {
    const cleared = removeSectSeals(battle, collector, actionId, sourceId, targets, "tianmo_li");
    for (const target of targets) {
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status", statusId: "sealImmune", remainingRounds: cleared.has(target.id) ? 2 : 1,
        sealSectId: "tianmo_li",
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("pansi-ling-silken-gaze")) {
    const cleared = removeSectSeals(battle, collector, actionId, sourceId, targets, "lingxiao_tiangong");
    for (const target of targets) {
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status", statusId: "sealImmune", remainingRounds: cleared.has(target.id) ? 2 : 1,
        sealSectId: "lingxiao_tiangong",
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("lingxiao-tiangong-heaven-eye")) {
    const points = source.toState().attributePoints;
    const magic = (points?.intellect ?? 0) > (points?.strength ?? 0);
    const heavenEyeExtraRound = hasSealNativeStarTalent(source, 11414) || hasSealNativeStarTalent(source, 8924) ? 1 : 0;
    for (const target of targets) {
      applyDamage(battle, collector, {
        actionId, sourceId, targetId: target.id, abilityId: sourceAbility?.id,
        damageKind: magic ? "magic" : "physical", ...(magic ? { element: "thunder" as const } : {}),
        basePower: 320, damageMultiplierBps: 7_000, targetCount: 1,
      }, random, rules);
      if (!target.isActive()) continue;
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status", statusId: "transformationRevealed", remainingRounds: 6 + heavenEyeExtraRound,
      }, random, rules, sourceAbility);
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status", statusId: "sealWeakness", remainingRounds: 3 + heavenEyeExtraRound, amountBps: 2_000,
      }, random, rules, sourceAbility);
    }
    return;
  }
  const applyEmptyCicada = (): void => {
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "magicImmune",
      remainingRounds: 1,
    }, random, rules, sourceAbility);
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "rageImmune",
      remainingRounds: 1,
    }, random, rules, sourceAbility);
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "defenseDown",
      remainingRounds: 1,
      amount: 0,
      amountBps: 3_000,
      defenseScope: "physical",
    }, random, rules, sourceAbility);
  };

  const countsAsSoulDefeat = (
    resolution: { transition?: { type: string } } | null,
    eventStart: number,
    targetId: UnitId,
    includeSurvivalTriggers = false,
  ): boolean => {
    const transitionType = resolution?.transition?.type;
    if (transitionType === "downed" || transitionType === "ghost" || transitionType === "exited") {
      return true;
    }
    if (!includeSurvivalTriggers) return false;
    if (transitionType === "revived") return true;
    return collector.events.slice(eventStart).some((event) => (
      (event.type === "DamageApplied"
        && event.targetId === targetId
        && ["life-guard", "last-stand", "sword-guardian", "divine-blessing"].includes(event.trigger ?? ""))
        || (event.type === "StatusApplied"
          && event.targetId === targetId
          && event.statusId === "unyielding")
        || (event.type === "ChanceRolled"
          && event.targetId === targetId
          && event.success
          && ["equipment.divine-rescue", "summon.life-saving", "tower.devout-revive"].includes(event.checkId))
    ));
  };

  const applyLingxiaoDefeatFollowUps = (
    primaryTarget: BattleUnit,
    initialResolution: { transition?: { type: string } } | null,
    initialEventStart: number,
    damageKind: "physical" | "magic",
    basePower: number,
  ): void => {
    let previousTarget = primaryTarget;
    let resolution = initialResolution;
    let eventStart = initialEventStart;
    const alreadyTargeted = new Set<UnitId>([primaryTarget.id]);

    for (let hitIndex = 1; hitIndex <= 2; hitIndex += 1) {
      if (!countsAsSoulDefeat(resolution, eventStart, previousTarget.id, true) || !source.isActive()) {
        return;
      }
      const candidates = battle.unitsOn(oppositeSide(source.side))
        .filter(unit => !alreadyTargeted.has(unit.id) && canSelectEnemy(source, unit, sourceAbility))
        .sort((left, right) => left.id.localeCompare(right.id));
      if (candidates.length === 0) return;
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId,
        targetId: previousTarget.id,
        checkId: "retarget-defeated",
        damageKind,
        hitIndex,
      });
      // Fenglei biyou 2: the duopo zhou follow-up has a 35% chance to attack the lowest-HP target first.
      const lowestHpFirst = damageKind === "magic" && hasMagicStarTalent(source, 11466)
        && starTalentRoll(battle, collector, random, actionId, sourceId, previousTarget.id, 11466, "pursuit-lowest-hp", 3_500);
      const followUpTarget = lowestHpFirst
        ? candidates.reduce((lowest, unit) => unit.hp < lowest.hp ? unit : lowest)
        : candidates[Math.min(
          candidates.length - 1,
          Math.floor(rollBps * candidates.length / BASIS_POINTS),
        )]!;
      alreadyTargeted.add(followUpTarget.id);
      collector.emit({
        type: "TargetRedirected",
        actionId,
        actorId: sourceId,
        requestedTargetId: previousTarget.id,
        forcedTargetId: followUpTarget.id,
        reason: "target-defeated",
      });
      eventStart = collector.events.length;
      resolution = applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: followUpTarget.id,
        damageKind,
        element: sourceAbility?.element,
        basePower,
        targetCount: 1,
        abilityId: sourceAbility?.id,
      }, random, rules);
      previousTarget = followUpTarget;
    }
  };

  if (is("tianmo-li-shadow-flash")) {
    for (const target of targets) {
      if (!target.isTargetable()) continue;
      applyDamage(battle, collector, {
        actionId, sourceId, targetId: target.id, damageKind: "physical", basePower: 250,
        targetCount: targets.length, abilityId: sourceAbility?.id,
      }, random, rules);
    }
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status", statusId: "stealthed", remainingRounds: 2,
    }, random, rules, sourceAbility);
    return;
  }

  if (is("ninja-hound")) {
    summonNinjaHound(battle, collector, actionId, sourceId, random);
    return;
  }

  if (is("empty-cicada")) {
    // Kongchan's duration, physical defense reduction and immunity scope follow the 01342 text; the immunity filter is narrowed by source in applyDamage.
    applyEmptyCicada();
    return;
  }

  if (is("bodhi-protection")) {
    const bodhiTalent = evaluateStarTalentSupport({
      actor: source.toState(),
      talentIds: source.toState().starTalentIds,
      pageId: source.toState().starTalentPageId,
      abilityId: sourceAbility?.id ?? "soul_wuliang_bodhi-protection",
      abilityCategory: "soulFormula",
    });
    const extraPhysicalImmunity = bodhiTalent.hooks.find((hook) => (
      hook.event === "wuliang-bodhi-protection-physical-count-plus-two"
    ))?.amountFlat ?? 0;
    for (const target of targets) {
      if (!target.isActive()) continue;
      const magicDefense = target.effectiveStats().magicDefense;
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "physicalImmune",
        remainingRounds: 1,
        hitsRemaining: 4 + Math.max(0, extraPhysicalImmunity),
      }, random, rules, sourceAbility);
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "defenseDown",
        remainingRounds: 1,
        amount: Math.floor(magicDefense * 2_000 / BASIS_POINTS),
        defenseScope: "magic",
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("tianmo-li-swallow-return")) {
    for (const target of targets) {
      if (!target.isTargetable()) continue;
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "sealed",
        restriction: "skills",
        remainingRounds: 3,
        chanceBps: 6_000,
      }, random, rules, sourceAbility);
    }
    applyEmptyCicada();
    return;
  }

  if (is("youming-difu-break-pansi-seal")) {
    const selected = targets.length === 0 ? [source] : targets;
    const previouslySealed = removeSectSeals(battle, collector, actionId, sourceId, selected, "pansi_ling");
    for (const target of selected) {
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "sealImmune",
        remainingRounds: previouslySealed.has(target.id) ? 2 : 1,
        sealSectId: "pansi_ling",
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("break-fangcun-seal", "break-pansi-seal")) {
    const sourceSectId = is("break-fangcun-seal") ? "qixing_fangcun" : "pansi_ling";
    const selected = targets.length === 0 ? [source] : targets;
    for (const target of selected) {
      const removed = target.removeStatuses((status) => {
        if (status.statusId !== "sealed" || !statusIsDispellable(status)) {
          return false;
        }
        const sealSource = battle.findUnit(status.sourceId);
        const sealSourceState = sealSource?.toState();
        return sealSourceState?.sectId === sourceSectId;
      });
      for (const status of removed) {
        collector.emit({
          type: "StatusRemoved",
          actionId,
          sourceId,
          targetId: target.id,
          statusId: status.statusId,
          sourceSkillId: status.sourceSkillId,
          statusSourceId: status.sourceId,
        });
      }
    }
    return;
  }

  if (is("purify-poison")) {
    const selected = targets.length === 0 ? [source] : targets;
    for (const target of selected) {
      removeSoulPoisonStatuses(collector, actionId, sourceId, target);
      if (sourceAbility?.sectId === "zhenyuan_wuzhuang") applyStatus(battle, collector, actionId, sourceId, target,
        { kind: "status", statusId: "poisonGuard", remainingRounds: 3 }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("fangcun-ghost-seal")) {
    for (const target of targets) {
      if (!isGhostCreature(target)) continue;
      // The native text only gives a very high success rate and some rounds; WEGO uses 95% and 3 rounds.
      applyStatus(battle, collector, actionId, sourceId, target,
        { kind: "status", statusId: "reviveBlocked", remainingRounds: 3, chanceBps: 9_500 }, random, rules, sourceAbility);
      if (target.hasStatus("reviveBlocked") && !target.isActive()) {
        const transition = target.consumeGhostCorpse();
        const cause = collector.events.find(event => event.type === "ActionStarted" && event.actionId === actionId);
        if (transition) emitDefeatTransition(target, transition, cause?.eventId ?? actionId, collector, actionId, sourceId);
      }
    }
    return;
  }
  if (is("fangcun-chase-seal")) {
    for (const target of targets) {
      applyStatus(battle, collector, actionId, sourceId, target,
        { kind: "status", statusId: "sealed", restriction: "skills", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000 }, random, rules, sourceAbility);
      const succeeded = collector.events.some(event => event.type === "StatusApplied" && event.actionId === actionId
        && event.targetId === target.id && event.statusId === "sealed" && event.sourceId === sourceId);
      if (!succeeded) continue;
      applyStatus(battle, collector, actionId, sourceId, target,
        { kind: "status", statusId: "defenseDown", defenseScope: "both", amountBps: 2_000, remainingRounds: 3 }, random, rules, sourceAbility);
      applyStatus(battle, collector, actionId, sourceId, source,
        { kind: "status", statusId: "sealed", restriction: "skills", remainingRounds: 3 }, random, rules, sourceAbility);
      source.starTalentBattle.fangcunChaseSeal = { round: battle.round, targetId: target.id };
    }
    return;
  }
  if (is("fangcun-dream-sleep")) {
    // Hit bonus, repeat/few-target penalties and slow amount are not published; group sleep uses the same-level base 30%, first target +10%, and each penalty -20%, applied after the level curve.
    const consecutive = source.starTalentBattle.fangcunLastDreamRound === battle.round - 1;
    const fewEnemies = battle.unitsOn(oppositeSide(source.side)).filter(unit => unit.isActive()).length < 4;
    source.starTalentBattle.fangcunLastDreamRound = battle.round;
    for (const [index, target] of targets.entries()) {
      applyStatus(battle, collector, actionId, sourceId, target, { kind: "status", statusId: "lightSleep",
        remainingRounds: 2,
        chanceBps: 3_000,
        sealChanceBonusBps: (index === 0 ? 1_000 : 0) - (consecutive ? 2_000 : 0) - (fewEnemies ? 2_000 : 0),
      }, random, rules, sourceAbility);
    }
    applyStatus(battle, collector, actionId, sourceId, source,
      { kind: "status", statusId: "speedDown", amountBps: 2_000, remainingRounds: 2 }, random, rules, sourceAbility);
    return;
  }

  if (is("wind-blessing")) {
    const target = targets.find((candidate) => candidate.isTargetable() && candidate.side !== source.side);
    if (target !== undefined) {
      // 1615 only confirms the damage result drops by 30%; WEGO's existing single-target physical baseline is 300, and the native damage
      // formula is not published, so 300 is not written as a native coefficient.
      applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: target.id,
        damageKind: "physical",
        basePower: 300,
        damageMultiplierBps: 7_000,
        targetCount: 1,
        abilityId: sourceAbility?.id,
        damageTags: ["revive-ignored"],
      }, random, rules);
    }
    const allies = battle.unitsOn(source.side)
      .filter((unit) => unit.id !== source.id && unit.isPlayerCharacter() && unit.isActive())
      .sort((left, right) => {
        const leftPoints = left.toState().attributePoints;
        const rightPoints = right.toState().attributePoints;
        const leftTotal = Object.values(leftPoints ?? {}).reduce((total, value) => total + value, 0);
        const rightTotal = Object.values(rightPoints ?? {}).reduce((total, value) => total + value, 0);
        const leftRatio = Math.max(leftPoints?.strength ?? 0, leftPoints?.intellect ?? 0)
          / Math.max(1, leftTotal);
        const rightRatio = Math.max(rightPoints?.strength ?? 0, rightPoints?.intellect ?? 0)
          / Math.max(1, rightTotal);
        return rightRatio - leftRatio || left.id.localeCompare(right.id);
      });
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status", statusId: "soulErasure", remainingRounds: 2,
    }, random, rules, sourceAbility);
    for (const ally of allies.slice(0, 2)) {
      applyStatus(battle, collector, actionId, sourceId, ally, {
        kind: "status", statusId: "soulErasure", remainingRounds: 1,
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("soul-erasure-mark")) {
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "perception",
      remainingRounds: 3,
    }, random, rules, sourceAbility);
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "soulErasure",
      remainingRounds: 3,
    }, random, rules, sourceAbility);
    return;
  }

  if (is("tiangong-thunder-shock", "tiangong-chaos-slash")) {
    const magic = is("tiangong-chaos-slash");
    const scope = magic ? "magic" : "physical";
    // The strength/magic conversion curve is not published; WEGO reaches the 20% cap at 5 points of the matching attribute per level.
    const points = source.toState().attributePoints;
    // Tianwei chixiao 3: enemy defense-down effects +10%, own jinglei zhan status +2 rounds.
    const enhanced = !magic && hasNativeStarTalent(source, 8915);
    const ratio = Math.min(2_000, Math.floor((magic ? points?.intellect ?? 0 : points?.strength ?? 0) * 400 / Math.max(1, source.level)));
    for (const target of targets) {
      const reduction = Math.floor((magic ? target.effectiveStats().magicDefense : target.effectiveStats().physicalDefense) * ratio / BASIS_POINTS);
      applyEffect(battle, collector, actionId, sourceId, {
        kind: "damage", damageKind: scope, basePower: magic ? 240 : 0,
      }, [target], random, rules, sourceAbility);
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status", statusId: "defenseDown", amount: enhanced ? Math.floor(reduction * 1.1) : reduction, defenseScope: scope, remainingRounds: 4,
      }, random, rules, sourceAbility);
      applyStatus(battle, collector, actionId, sourceId, source, {
        kind: "status", statusId: "defenseDown", amount: reduction, defenseScope: scope, remainingRounds: enhanced ? 5 : 3,
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("pansi-lament")) {
    for (const target of targets) {
      const last = source.starTalentBattle.pansiLastLamentUse;
      const consecutiveUses = last?.targetId === target.id && last.round === battle.round - 1 ? last.consecutiveUses + 1 : 1;
      source.starTalentBattle.pansiLastLamentUse = { targetId: target.id, round: battle.round, consecutiveUses };
      // The native text does not publish the chance decay or HP duration curve; WEGO halves the chance on each consecutive cast and takes 1 to 4 rounds by HP ratio.
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status", statusId: "reviveBlocked",
        remainingRounds: Math.max(1, Math.ceil(4 * target.hp / Math.max(1, target.baseStats.maxHp))),
        chanceBps: Math.floor(8_000 / (2 ** (consecutiveUses - 1))),
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("tiangong-purify-tianmo")) {
    removeSectSeals(battle, collector, actionId, sourceId, targets, "tianmo_li");
    return;
  }
  if (is("set-wake-tiangong")) {
    // Wange lanyu 3: the awaken effect is replaced by marking quzhu-yin, which always turns revivable at round end.
    if (hasSealStarSkill(source, 12110)) {
      for (const target of targets) {
        for (const status of target.statuses) if (status.statusId === "banishedYin") markStatus(target, status, { starTriggered: true });
      }
      return;
    }
    removeSectSeals(battle, collector, actionId, sourceId, targets, "lingxiao_tiangong");
    return;
  }

  if (is("tiangong-thunder-wrath")) {
    // The native text does not publish the strength/magic vs. success-rate formula; WEGO keeps its 80% check for now and does not present it as the native formula.
    for (const target of targets) {
      const success = rollSummonChance(battle, collector, random, actionId, sourceId,
        target.id, "sect-status", 8_000);
      applyDrain(battle, collector, actionId, sourceId, target, {
        kind: "drain", resource: "hp", amountBps: success ? 2_500 : 500,
      }, random, rules);
      if (success) {
        applyDrain(battle, collector, actionId, sourceId, target, {
          kind: "drain", resource: "mp", amountBps: 2_500,
        }, random, rules);
        applyStatus(battle, collector, actionId, sourceId, target, {
          kind: "status", statusId: "isolated", remainingRounds: 3,
        }, random, rules, sourceAbility);
      }
    }
    return;
  }

  if (is("mirror-flower")) {
    for (const target of targets) {
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "magicImmune",
        remainingRounds: 1,
      }, random, rules, sourceAbility);
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "mirrorFlower",
        remainingRounds: 1,
        reflectBps: BASIS_POINTS,
        randomEnemyTarget: true,
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("putuo-cashout-lotus")) {
    const cashoutSupport = evaluateStarTalentSupport({
      actor: source.toState(),
      talentIds: source.toState().starTalentIds,
      pageId: source.toState().starTalentPageId,
      abilityId: sourceAbility?.id ?? "soul_nanhai_putuo_compassion_wave",
      abilityCategory: "soulFormula",
    });
    const cashoutTalent = cashoutSupport.hooks.find((hook) => (
      hook.event === "putuo-cashout-first-two-damage-to-heal"
    ));
    const cashoutGuard = cashoutSupport.hooks.find(hook => hook.event === "putuo-cashout-magic-damage-minus-thirty");
    for (const target of targets) {
      const regenerations = target.statuses.filter(
        (status): status is Extract<StatusInstance, { statusId: "regeneration" }> => (
          status.statusId === "regeneration"
        ),
      );
      for (const regeneration of regenerations) {
        const regenerationSource = battle.findUnit(regeneration.sourceId);
        if (regenerationSource?.toState().sectId !== "nanhai_putuo") {
          continue;
        }
        const remainingTicks = Math.max(2, regeneration.remainingRounds);
        if (target.isActive()) {
          applyHeal(
            battle,
            collector,
            actionId,
            sourceId,
            target,
            regeneration.hpAmount * remainingTicks + 200,
            rules,
            0,
            random,
            regeneration.injuryAmount * remainingTicks,
            undefined,
            { activeSkillHeal: true },
          );
        }
        const removed = target.removeStatuses((status) => (
          status.statusId === "regeneration" && status.sourceId === regeneration.sourceId
        ), 1);
        for (const status of removed) {
          collector.emit({
            type: "StatusRemoved",
            actionId,
            sourceId,
            targetId: target.id,
            statusId: status.statusId,
            sourceSkillId: status.sourceSkillId,
          });
        }
      }
      if (cashoutTalent !== undefined) {
        target.starTalentBattle.putuoCashoutDamageConversionRound = battle.round;
        target.starTalentBattle.putuoCashoutDamageConversionsThisRound = 0;
      }
      if (cashoutGuard !== undefined && target.isActive()) {
        const guard: StatusInstance = { statusId: "damageReduction", sourceId, remainingRounds: cashoutGuard.remainingRounds ?? 1,
          amountBps: cashoutGuard.amountBps ?? 0, damageKind: "magic", sourceSkillId: `star-talent.${cashoutGuard.nativeTalentId}`, special: true };
        target.applyStatusInstance(guard);
        emitStarTalentStatusApplied(collector, actionId, sourceId, target, guard);
      }
    }
    return;
  }

  if (is("nanhai-putuo-paradise-return")) {
    for (const target of targets) {
      if (target.condition === "downed") {
        applyRevive(battle, collector, actionId, sourceId, target, {
          kind: "revive",
          // Standing heals are separate. Downed targets show 546 at skill 119 and 531 with +40 at 109.
          hpLevelFactor: 4,
          injuryHpBps: 13_000,
        }, random, rules);
      } else if (target.isActive()) {
        const paradiseSkillLevel = unitSkillLevel(battle.getUnit(sourceId), sourceAbility?.id);
        applyHeal(battle, collector, actionId, sourceId, target, skillCurveScale(1_000, paradiseSkillLevel), rules, 0, random,
          skillCurveScale(240, paradiseSkillLevel), undefined, { activeSkillHeal: true });
      }
    }
    return;
  }

  if (is("sect-regeneration")) {
    const selected = targets.length === 0 ? [source] : targets;
    for (const target of selected) {
      if (!target.isActive()) continue;
      // Shengsheng buxi's recovery over time still uses WEGO's existing 5% HP and 1% injury settings;
      // lifeBreath is only the native status marker that existing star-talent conditions need, with value 0.
      applyWuzhuangLifeBreathWithRegeneration(
        battle,
        collector,
        actionId,
        sourceId,
        target,
        3,
        1,
        0,
        random,
        rules,
        sourceAbility,
      );
    }
    return;
  }

  if (is("difu-death-contract")) {
    const pet = targets[0];
    if (!pet || !pet.isActive()) return;
    const hpBefore = pet.hp;
    const preserveOneHp = isYoumingDeathContractAbilityId(sourceAbility?.id)
      && hasSupportStarTalentSkill(source, 9518)
      && isGhostCreature(pet);
    applyDamage(battle, collector, { actionId, sourceId, targetId: pet.id, damageKind: "direct",
      basePower: preserveOneHp ? Math.max(0, hpBefore - 1) : hpBefore,
      abilityId: sourceAbility?.id, trigger: "self-sacrifice" }, random, rules);
    source.starTalentBattle.difuDeathContractUsedPetIds = [...(source.starTalentBattle.difuDeathContractUsedPetIds ?? []), pet.id];
    if (pet.id.includes("-underworld-companion-")) source.starTalentBattle.difuDeathContractCompanionCooldownUntilRound = battle.round + 8;
    // WEGO setting: recovery uses current HP before the sacrifice; HP and injury are each capped at level x 35 from the native text.
    const recovery = Math.min(hpBefore, unitSkillLevel(source, sourceAbility?.id) * 35);
    applyHeal(battle, collector, actionId, sourceId, source, recovery, rules, 0, random, recovery, undefined, { maximumRecoveryAmount: recovery });
    applyStatus(battle, collector, actionId, sourceId, source,
      { kind: "status", statusId: "damageReduction", remainingRounds: 1, amountBps: 2_000 }, random, rules, sourceAbility);
    return;
  }
  if (is("difu-corpse-blast")) {
    const corpse = targets[0];
    if (!corpse || corpse.condition !== "ghost") return;
    const enemyCorpse = corpse.side !== source.side;
    const transition = corpse.consumeGhostCorpse();
    const started = collector.events.find(event => event.type === "ActionStarted" && event.actionId === actionId);
    if (transition) emitDefeatTransition(corpse, transition, started?.eventId ?? actionId, collector, actionId, sourceId);
    const victims = battle.unitsOn(oppositeSide(source.side)).filter(unit => canSelectEnemy(source, unit, sourceAbility))
      .sort((a, b) => b.effectiveStats().speed - a.effectiveStats().speed || a.id.localeCompare(b.id)).slice(0, 3);
    // WEGO setting: base damage is skill level x 8; the native text only confirms three targets and a 30% coefficient for enemy corpses.
    const basePower = unitSkillLevel(source, sourceAbility?.id) * 8;
    const nodeMultiplier = hasSupportStarTalentSkill(source, 9536) ? 15_000 : BASIS_POINTS;
    for (const target of victims) applyDamage(battle, collector, { actionId, sourceId, targetId: target.id,
      damageKind: "direct", basePower: Math.floor(basePower * nodeMultiplier / BASIS_POINTS * (enemyCorpse ? 0.3 : 1)),
      abilityId: sourceAbility?.id, targetCount: victims.length }, random, rules);
    return;
  }
  if (is("lingxiao-thunder-tribulation")) {
    // Leijie tianjiang: on success removes 25% of current HP and mana (each at most skill level x 50); on failure removes only 5% of current HP (at most skill level x 15).
    const target = targets.find((candidate) => candidate.isTargetable());
    if (!target) return;
    const skillLevel = unitSkillLevel(battle.getUnit(sourceId), sourceAbility?.id);
    const success = readRoll(random, { round: battle.round, actionId, sourceId, targetId: target.id,
      checkId: "lingxiao.thunder-tribulation" }) < LINGXIAO_TRIBULATION_SUCCESS_BPS;
    if (success) {
      for (const resource of ["hp", "mp"] as const) {
        applyDrain(battle, collector, actionId, sourceId, target,
          { kind: "drain", resource, amountBps: 2_500, maximumAmount: skillLevel * 50 }, random, rules);
      }
    } else {
      applyDrain(battle, collector, actionId, sourceId, target,
        { kind: "drain", resource: "hp", amountBps: 500, maximumAmount: skillLevel * 15 }, random, rules);
    }
    return;
  }
  if (is("difu-life-death-judgment")) {
    // Shengsi pan: earth fixed damage; a chance to double, and if it does not double, the caster also takes the same single share.
    // The native text gives neither chance nor coefficient: the per-level coefficient and double chance are WEGO settings, fitted to about 900 single and about 1800 double observed in recorded Zhenmo battles.
    const target = targets.find((candidate) => candidate.isTargetable());
    if (!target) return;
    const doubled = readRoll(random, { round: battle.round, actionId, sourceId, targetId: target.id,
      checkId: "difu.life-death-judgment" }) < DIFU_JUDGMENT_DOUBLE_CHANCE_BPS;
    applyEffect(battle, collector, actionId, sourceId,
      { kind: "fixedDamage", perSkillLevel: DIFU_JUDGMENT_PER_SKILL_LEVEL * (doubled ? 2 : 1) }, [target], random, rules, sourceAbility);
    // Mingwang chixiao 1: shengsi pan terrifies the target for two rounds.
    if (target.isActive() && hasSupportStarTalentSkill(source, 9556)) {
      applyStatus(battle, collector, actionId, sourceId, target, { kind: "status", statusId: "feared", remainingRounds: 2 }, random, rules, sourceAbility);
    }
    const self = battle.getUnit(sourceId);
    if (!doubled && self.isActive()) {
      applyEffect(battle, collector, actionId, sourceId,
        { kind: "fixedDamage", perSkillLevel: DIFU_JUDGMENT_PER_SKILL_LEVEL }, [self], random, rules, sourceAbility);
    }
    return;
  }
  if (is("life-siphon")) {
    for (const target of targets) {
      if (!target.isActive()) continue;
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "lifeSiphon",
        remainingRounds: 3,
        // Native life siphon: 7% of target max HP per round, also capped at target level x 15;
        // at round end each final heal target is further capped at source level x 3.
        amountBps: 700,
        damageCapPerTargetLevel: 15,
        healingCapPerSourceLevel: 3,
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("wuming-cloud-triple")) {
    const primary = targets.find((candidate) => candidate.isTargetable());
    if (!primary) return;
    const usedTargetIds = new Set<UnitId>([primary.id]);
    for (let hitIndex = 0; hitIndex < 3; hitIndex += 1) {
      const eligible = battle.unitsOn(oppositeSide(source.side))
        .filter(unit => canSelectEnemy(source, unit, sourceAbility))
        .sort((left, right) => left.id.localeCompare(right.id));
      let candidates = hitIndex === 0 ? [primary] : eligible.filter(unit => !usedTargetIds.has(unit.id));
      if (!candidates.length) candidates = eligible.filter(unit => unit !== primary);
      if (!candidates.length) candidates = eligible;
      if (!candidates.length) break;

      let targetPool = candidates;
      if (hitIndex > 0) {
        const pets = candidates.filter((unit) => unit.kind === "summon");
        const priorityRoll = readRoll(random, {
          round: battle.round,
          actionId,
          sourceId,
          targetId: primary.id,
          checkId: "sect-extra-target",
          hitIndex,
        });
        // The native text only says "fairly high chance"; WEGO keeps its existing 75% pet bias and does not treat it as
        // a fixed chance published by the client.
        targetPool = pets.length > 0 && priorityRoll < 7_500 ? pets : candidates;
      }
      const selectionRoll = hitIndex === 0 ? 0 : readRoll(random, {
        round: battle.round,
        actionId,
        sourceId,
        targetId: primary.id,
        checkId: "sect-follow-up-target",
        hitIndex,
      });
      const target = targetPool[Math.min(
        targetPool.length - 1,
        Math.floor(selectionRoll * targetPool.length / BASIS_POINTS),
      )]!;
      usedTargetIds.add(target.id);
      applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: target.id,
        damageKind: "physical",
        basePower: 260,
        targetCount: 1,
        abilityId: sourceAbility?.id,
        hitIndex,
      }, random, rules);
    }
    return;
  }

  if (is("wuming-soul-slash")) {
    const [primary, ...secondary] = targets;
    if (primary) {
      applyCleanse(battle, collector, actionId, sourceId, primary, "all", 1, undefined, [], random, true);
    }
    for (const target of secondary) {
      applyCleanse(battle, collector, actionId, sourceId, target, "all", undefined, 5_000, [], random);
    }
    const defeatEventStart = collector.events.length;
    for (const target of targets) {
      if (!target.isTargetable()) continue;
      applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: target.id,
        damageKind: "physical",
        basePower: 300,
        damageTags: ["ghost-bane", "revive-ignored"],
        targetCount: targets.length,
        abilityId: sourceAbility?.id,
      }, random, rules);
    }
    const defeatedTargetIds = new Set<UnitId>();
    for (const event of collector.events.slice(defeatEventStart)) {
      if (!WUMING_DEFEAT_EVENT_TYPES.has(event.type) || !("causeEventId" in event)) continue;
      const cause = collector.events.find(candidate => candidate.eventId === event.causeEventId);
      if (cause?.type === "DamageApplied" && cause.actionId === actionId && cause.sourceId === sourceId) {
        defeatedTargetIds.add(event.targetId);
      }
    }
    if (defeatedTargetIds.size > 0) {
      applyStatus(battle, collector, actionId, sourceId, source, {
        kind: "status",
        statusId: "soulErasure",
        remainingRounds: defeatedTargetIds.size,
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("wanshou-ling-war-eight-directions")) {
    applySoulDamage(battle, collector, actionId, sourceId, targets, random, rules, sourceAbility, "physical", 300);
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "counterAttack",
      remainingRounds: 3,
      chanceBps: 10_000,
      amountBps: 10_000,
    }, random, rules, sourceAbility);
    return;
  }

  if (is("pansi-ling-shape-shadow-follow")) {
    summonSoulClone(battle, collector, actionId, sourceId);
    return;
  }

  if (is("pansi-ling-blood-sacrifice")) {
    for (const target of targets) {
      // Empirical estimate. The same sacrifice heals different targets by different amounts.
      // At skill 129, a target with 4482 max HP received 1522. Other modifiers are not fully isolated.
      applyRevive(battle, collector, actionId, sourceId, target, {
        kind: "revive", hpLevelFactor: 6, hpPercentBps: 1_500, injuryHpBps: 13_000,
      }, random, rules);
    }
    if (source.isActive()) {
      const hpBefore = source.hp;
      const injuryBefore = source.injury;
      source.setResource("hp", 1);
      source.addInjury(Math.max(0, source.baseStats.maxHp - 1 - source.injury));
      const hpLost = Math.max(0, hpBefore - source.hp);
      if (hpLost > 0 || injuryBefore !== source.injury) {
        collector.emit({
          type: "DamageApplied",
          actionId,
          sourceId,
          targetId: sourceId,
          damageKind: "direct",
          damageOrigin: "passive",
          basePower: hpLost,
          amount: hpLost,
          hpBefore,
          hpAfter: source.hp,
          trigger: "self-sacrifice",
          injuryBefore,
          injuryAfter: source.injury,
        });
      }
      if (battle.mode === "pvp") {
        const maximumManaCost = Math.floor(source.baseStats.maxMp * 5_000 / BASIS_POINTS);
        applyManaDamage(collector, actionId, sourceId, source, maximumManaCost);
      }
    }
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "reviveCooldown",
      remainingRounds: 3,
    }, random, rules, sourceAbility);
    return;
  }

  if (is("youming-difu-death-withering")) {
    const poisoned = targets[0];
    if (!poisoned?.isActive()) return;
    applyStatus(battle, collector, actionId, sourceId, poisoned, {
      kind: "status", statusId: "poison", remainingRounds: 3,
      amount: 300, injuryBps: BASIS_POINTS, poisonKind: "gu",
    }, random, rules, sourceAbility);
    if (!collector.events.some(event => event.type === "StatusApplied" && event.actionId === actionId
      && event.targetId === poisoned.id && event.statusId === "poison")) return;
    const poison = poisoned.statuses.find(
      (status): status is Extract<StatusInstance, { statusId: "poison" }> => status.statusId === "poison"
        && status.poisonKind === "gu" && status.sourceId === sourceId,
    );
    if (!poison) return;
    for (const target of targets.slice(1, 5)) {
      if (!target.isActive()) continue;
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "poison",
        remainingRounds: poison.remainingRounds,
        amount: poison.damage,
        injuryBps: poison.injuryBps,
        poisonKind: poison.poisonKind,
        chanceBps: 5_000,
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("youming-difu-soul-binding-art")) {
    for (const target of targets) {
      if (!target.isActive()) continue;
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "attackDown",
        remainingRounds: 2,
        amountBps: 1_000,
        attackScope: "both",
      }, random, rules, sourceAbility);
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "defenseDown",
        remainingRounds: 2,
        amountBps: 1_000,
        defenseScope: "both",
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("wanshou-ling-blood-devour")) {
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "bloodDevour",
      remainingRounds: 3,
      damageIgnoreReductionBps: BASIS_POINTS,
    }, random, rules, sourceAbility);
    applySoulDamage(battle, collector, actionId, sourceId, targets, random, rules, sourceAbility, "physical", 320, 0, [], 2_000);
    return;
  }
  if (is("wanshou-ling-lion-king-roar")) {
    applySoulDamage(battle, collector, actionId, sourceId, targets, random, rules, sourceAbility, "physical", 220);
    for (const target of targets.filter((unit) => !unit.isPlayerCharacter()).slice(0, 2)) {
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status", statusId: "confused", remainingRounds: 1, chanceBps: 5_000,
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("wanshou-ling-sky-flash")) {
    applySoulDamage(battle, collector, actionId, sourceId, targets, random, rules, sourceAbility, "physical", 240);
    const beastForm = source.statuses.find(
      (status): status is Extract<StatusInstance, { statusId: "beastForm" }> => status.statusId === "beastForm",
    );
    if (beastForm) {
      applyStatus(battle, collector, actionId, sourceId, source, {
        kind: "status",
        statusId: "beastForm",
        remainingRounds: beastForm.remainingRounds + 1,
        ...(beastForm.physicalAttackBonusBps === undefined ? {} : {
          physicalAttackBonusBps: beastForm.physicalAttackBonusBps,
        }),
      }, random, rules, sourceAbility);
    }
    return;
  }

  if (is("wuliang-pharmacist-chant")) {
    for (const target of targets) {
      const hadPoison = target.statuses.some((status) => {
        const statusId = status.statusId as string;
        return statusId === "poison" || statusId === "magicPoison" || statusId === "alcoholPoison";
      });
      removeSoulPoisonStatuses(collector, actionId, sourceId, target);
      const poisonGuard = {
        statusId: "poisonGuard" as const,
        sourceId,
        remainingRounds: hadPoison ? 3 : 1,
      };
      target.applyStatusInstance(poisonGuard);
      collector.emit({
        type: "StatusApplied",
        actionId,
        sourceId,
        targetId: target.id,
        statusId: poisonGuard.statusId,
        remainingRounds: poisonGuard.remainingRounds,
      });
      // Xuanhu zidian 1: wanwu huichun goes through the healing entry; yaoshi zhou does not heal and is checked here.
      if (target.isActive() && hasSupportStarTalentSkill(source, 8610)
        && starTalentRoll(battle, collector, random, actionId, sourceId, target.id, 8610, "luohan", 3_000)) {
        applyWuliangBlessing(battle, collector, actionId, sourceId, target, WULIANG_LUOHAN_ABILITY_ID, random, rules);
      }
    }
    return;
  }
  if (is("nanhai-putuo-purify-qiankun")) {
    const previouslySealed = removeSectSeals(battle, collector, actionId, sourceId, targets, "zhenyuan_wuzhuang");
    for (const target of targets) {
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status", statusId: "sealImmune", remainingRounds: previouslySealed.has(target.id) ? 2 : 1,
        sealSectId: "zhenyuan_wuzhuang",
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("zhenyuan-wuzhuang-rune-break")) {
    const previouslySealed = removeSectSeals(battle, collector, actionId, sourceId, targets, "qixing_fangcun");
    for (const target of targets) {
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status", statusId: "sealImmune", remainingRounds: previouslySealed.has(target.id) ? 2 : 1,
        sealSectId: "qixing_fangcun",
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("qixing-fangcun-seventy-two-transformations")) {
    applyTransformationCard(
      battle,
      collector,
      actionId,
      source,
      random,
      rules,
      sourceAbility,
      transformationCardId,
      targets[0],
    );
    return;
  }
  if (is("qixing-fangcun-dream-seal")) {
    for (const target of targets) {
      if (!target.isTargetable()) continue;
      const consecutiveUses = battle.recordDreamSealUse(source.id, target.id);
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "lightSleep",
        remainingRounds: 3,
        sealRoundsBySkillLevel: true,
        chanceBps: DREAM_SEAL_BASE_CHANCE_BPS,
        sealChanceBonusBps: -(consecutiveUses - 1) * DREAM_SEAL_REPEAT_PENALTY_BPS,
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("qixing-fangcun-cloud-somersault")) {
    const target = targets[0] ?? source;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "sect-status",
    });
    const success = rollBps < 5_000;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "sect-status",
      probabilityBps: 5_000,
      rollBps,
      success,
    });
    if (success) {
      const enemySummon = battle.mode === "pvp"
        && target.side !== source.side
        && target.kind === "summon";
      const escapeTargets = enemySummon
        ? [target]
        : battle.unitsOn(source.side).filter((unit) => unit.kind !== "system" && unit.isActive());
      for (const escapeTarget of escapeTargets) {
        if (escapeTarget.kind === "hero") escapeTarget.withdrewWithParty = true;
        else if (!escapeTarget.forceEscapeExit()) continue;
        collector.emit({
          type: "FleeResolved",
          actionId,
          actorId: escapeTarget.id,
          automatic: false,
          probabilityBps: BASIS_POINTS,
          success: true,
        });
      }
    }
    return;
  }

  if (is("wuming-gu-annihilation")) {
    const sourceTalentIds = (source.toState().starTalentIds ?? []).map(starTalentEffectId);
    const duocuiAnnihilation = sourceTalentIds.includes(9796) || sourceTalentIds.includes(12209);
    const recoveryBps = WUMING_ANNIHILATION_RECOVERY_BPS + (duocuiAnnihilation ? 1_000 : 0);
    const defeatRecoveryBps = WUMING_ANNIHILATION_DEFEAT_RECOVERY_BPS + (duocuiAnnihilation ? 1_000 : 0);
    for (const target of targets) {
      if (!target.isTargetable()) continue;
      const resolution = applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: target.id,
        damageKind: "physical",
        basePower: 300,
        attackPowerBonusBps: WUMING_TEMPORARY_ATTACK_BONUS_BPS,
        targetCount: Math.max(1, targets.length),
        damageTags: ["revive-ignored"],
        abilityId: sourceAbility?.id,
        sourceHealTarget: "source",
        sourceHealBps: recoveryBps,
        sourceHealOnDefeatBps: defeatRecoveryBps,
        sourceHealInjuryBps: recoveryBps,
        sourceHealInjuryOnDefeatBps: defeatRecoveryBps,
      }, random, rules);
      if (resolution !== null) {
        const actualDamage = Math.max(0, resolution.hpBefore - resolution.hpAfter);
        if (actualDamage > 0 && !isGhostCreature(target)) {
          const manaRecoveryBps = resolution.transition === undefined ? recoveryBps : defeatRecoveryBps;
          const manaChange = source.restoreMp(Math.floor(actualDamage * manaRecoveryBps / BASIS_POINTS));
          if (manaChange.after > manaChange.before) {
            collector.emit({
              type: "ManaRestored",
              actionId,
              sourceId,
              targetId: source.id,
              amount: manaChange.after - manaChange.before,
              mpBefore: manaChange.before,
              mpAfter: manaChange.after,
            });
          }
        }
      }
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "reviveBlocked",
        remainingRounds: 3,
      }, random, rules, sourceAbility);
    }
    // Ducui biyou 1: after attacking, also applies huiming to the one enemy with the lowest HP, preferring pets; targets that jimie already marked are not repeated.
    const extra = duocuiAnnihilation ? battle.unitsOn(oppositeSide(source.side))
      .filter(unit => unit.isActive() && !targets.includes(unit) && unit.kind !== "system")
      .sort((left, right) => Number(right.kind === "summon") - Number(left.kind === "summon")
        || left.hp - right.hp || left.id.localeCompare(right.id))[0] : undefined;
    if (extra) applyStatus(battle, collector, actionId, sourceId, extra,
      { kind: "status", statusId: "reviveBlocked", remainingRounds: 2 }, random, rules, sourceAbility);
    return;
  }

  if (is("wuming-gu-void-shadow")) {
    applySoulDamage(
      battle,
      collector,
      actionId,
      sourceId,
      targets,
      random,
      rules,
      sourceAbility,
      "physical",
      300,
      0,
      [],
      0,
      WUMING_TEMPORARY_ATTACK_BONUS_BPS,
    );
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "stealthed",
      remainingRounds: 1,
    }, random, rules, sourceAbility);
    return;
  }

  if (is("wuming-gu-relocation-blade")) {
    applySoulDamage(battle, collector, actionId, sourceId, targets, random, rules, sourceAbility, "physical", 300);
    for (const target of targets) {
      transferWumingAttributeStatuses(battle, collector, actionId, source, target, random);
    }
    return;
  }
  if (is("wuming-gu-wind-blade")) {
    applySoulDamage(battle, collector, actionId, sourceId, targets, random, rules, sourceAbility, "physical", 300);
    const allies = battle.unitsOn(source.side)
      .filter((unit) => unit.id !== source.id && unit.isPlayerCharacter() && unit.isActive())
      .sort((left, right) => {
        const leftPoints = left.toState().attributePoints;
        const rightPoints = right.toState().attributePoints;
        const leftPower = Math.max(leftPoints?.strength ?? 0, leftPoints?.intellect ?? 0)
          / Math.max(1, Object.values(leftPoints ?? {}).reduce((total, value) => total + value, 0));
        const rightPower = Math.max(rightPoints?.strength ?? 0, rightPoints?.intellect ?? 0)
          / Math.max(1, Object.values(rightPoints ?? {}).reduce((total, value) => total + value, 0));
        return rightPower - leftPower || left.id.localeCompare(right.id);
      });
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "soulErasure",
      remainingRounds: 2,
    }, random, rules, sourceAbility);
    for (const ally of allies.slice(0, 2)) {
      applyStatus(battle, collector, actionId, sourceId, ally, {
        kind: "status",
        statusId: "soulErasure",
        remainingRounds: 1,
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("tiance-thousand-mile-charge")) {
    let defeatedCount = 0;
    for (const target of targets) {
      if (!target.isTargetable()) continue;
      const eventStart = collector.events.length;
      const resolution = applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: target.id,
        damageKind: "physical",
        basePower: 320,
        targetCount: 1,
        abilityId: sourceAbility?.id,
      }, random, rules);
      if (countsAsSoulDefeat(resolution, eventStart, target.id)) {
        defeatedCount += 1;
      }
    }
    if (source.isActive() && !skipsHpCost(source, battle.round)) {
      const amount = Math.max(1, Math.floor(source.hp * 500 / BASIS_POINTS));
      applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: source.id,
        damageKind: "direct",
        // A skill's self-damage cost is not action damage; it is passive damage.
        damageOrigin: "passive",
        basePower: amount,
        abilityId: sourceAbility?.id,
      }, random, rules);
    }
    if (source.isActive()) {
      source.addRushingDefeats(defeatedCount);
      applyStatus(battle, collector, actionId, sourceId, source, {
        kind: "status",
        statusId: "rushing",
        remainingRounds: 4,
        stacks: source.rushingStacks,
        damageBonusBps: source.rushingDamageBonusBps,
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("tiance-golden-iron-warhorse")) {
    for (const target of targets) {
      if (!target.isTargetable()) continue;
      const resolution = applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: target.id,
        damageKind: "physical",
        element: sourceAbility?.element,
        basePower: 320,
        targetCount: 1,
        abilityId: sourceAbility?.id,
      }, random, rules);
      if (resolution?.transition === undefined
        || (resolution.transition.type !== "downed"
          && resolution.transition.type !== "ghost"
          && resolution.transition.type !== "exited")) {
        continue;
      }
      const followUpTarget = findExtraTarget(battle, source, target, sourceAbility);
      if (followUpTarget === undefined) continue;
      collector.emit({
        type: "TargetRedirected",
        actionId,
        actorId: sourceId,
        requestedTargetId: target.id,
        forcedTargetId: followUpTarget.id,
        reason: "target-defeated",
      });
      applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: followUpTarget.id,
        damageKind: "physical",
        element: sourceAbility?.element,
        basePower: 320,
        targetCount: 1,
        abilityId: sourceAbility?.id,
      }, random, rules);
    }
    if (source.isActive() && !skipsHpCost(source, battle.round)) {
      const amount = Math.max(1, Math.floor(source.hp * 500 / BASIS_POINTS));
      applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: source.id,
        damageKind: "direct",
        // A skill's self-damage cost is not action damage; it is passive damage.
        damageOrigin: "passive",
        basePower: amount,
        abilityId: sourceAbility?.id,
      }, random, rules);
    }
    applyStatus(battle, collector, actionId, sourceId, source, {
      kind: "status",
      statusId: "goldenIron",
      remainingRounds: 3,
      damageRecoveryBps: 2_000,
      noHpCost: true,
    }, random, rules, sourceAbility);
    return;
  }
  if (is("lingxiao-tiangong-seal-demon-slash")) {
    const target = targets.find((candidate) => candidate.isTargetable());
    if (!target) return;
    applyDamage(battle, collector, {
      actionId,
      sourceId,
      targetId: target.id,
      damageKind: "physical",
      basePower: 220,
      targetCount: 1,
      abilityId: sourceAbility?.id,
    }, random, rules);
    if (target.isActive()) {
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "sealed",
        restriction: "skills",
        remainingRounds: 2,
        chanceBps: 6_000,
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("lingxiao-tiangong-soul-chaser", "lingxiao-tiangong-soul-seizing-curse")) {
    const damageKind = is("lingxiao-tiangong-soul-chaser") ? "physical" : "magic";
    const target = targets.find((candidate) => candidate.isTargetable());
    if (!target) return;
    const eventStart = collector.events.length;
    const resolution = applyDamage(battle, collector, {
      actionId,
      sourceId,
      targetId: target.id,
      damageKind,
      element: sourceAbility?.element,
      basePower: 320,
      targetCount: 1,
      abilityId: sourceAbility?.id,
    }, random, rules);
    applyLingxiaoDefeatFollowUps(target, resolution, eventStart, damageKind, 320);
    return;
  }
  if (is("lingxiao-tiangong-lock-spirit-tactic")) {
    const target = targets.find((candidate) => candidate.isTargetable());
    if (!target) return;
    applyDamage(battle, collector, {
      actionId,
      sourceId,
      targetId: target.id,
      damageKind: "magic",
      element: sourceAbility?.element,
      basePower: 320,
      targetCount: 1,
      abilityId: sourceAbility?.id,
    }, random, rules);
    if (target.isActive()) {
      applyStatus(battle, collector, actionId, sourceId, target, {
        kind: "status",
        statusId: "sealed",
        restriction: "skills",
        remainingRounds: 2,
        chanceBps: 6_000,
      }, random, rules, sourceAbility);
    }
    return;
  }
  if (is("youming-difu-walking-corpse")) {
    let successfulUse = false;
    for (const target of targets) {
      if (target.condition !== "ghost" || target.kind !== "summon") continue;
      const targetState = target.toState();
      const ownSummon = targetState.summonOwnerId === source.id;
      const nonOwnSummon = !ownSummon;
      const usedNonOwnTarget = battle.walkingCorpseUsedTargetIds[target.id] === true;
      if (target.side === source.side) {
        if (nonOwnSummon && usedNonOwnTarget) continue;
        const hpAfter = target.reviveFromGhost(target.baseStats.maxHp);
        if (hpAfter !== null) {
          collector.emit({ type: "SummonRevived", targetId: target.id, hpAfter });
          successfulUse = true;
          if (nonOwnSummon) battle.walkingCorpseUsedTargetIds[target.id] = true;
        }
      } else {
        if (usedNonOwnTarget) continue;
        if (summonCorpseMirror(battle, collector, actionId, sourceId, target)) {
          battle.walkingCorpseUsedTargetIds[target.id] = true;
          successfulUse = true;
        }
      }
    }
    if (successfulUse) {
      battle.walkingCorpseCasterUses[source.id] = Math.min(
        WALKING_CORPSE_MAX_USES,
        (battle.walkingCorpseCasterUses[source.id] ?? 0) + 1,
      );
      applyWalkingCorpseCasterDefensePenalty(battle, collector, actionId, source);
    }
    return;
  }
  throw new Error(`不支持的御魂法诀：${formula}。`);
}

function applySoulDamage(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility: AbilityDefinition | undefined,
  damageKind: "physical" | "magic",
  basePower: number,
  defenseIgnoreBps = 0,
  damageTags: readonly DamageTag[] = [],
  sourceHealBps = 0,
  attackPowerBonusBps = 0,
): void {
  for (const target of targets) {
    if (!target.isTargetable()) continue;
    applyDamage(battle, collector, {
      actionId,
      sourceId,
      targetId: target.id,
      damageKind,
      element: sourceAbility?.element,
      basePower,
      targetCount: Math.max(1, targets.length),
      defenseIgnoreBps,
      damageTags: [...damageTags],
      abilityId: sourceAbility?.id,
      ...(attackPowerBonusBps === 0 ? {} : { attackPowerBonusBps }),
      ...(sourceHealBps === 0 ? {} : { sourceHealBps }),
    }, random, rules);
  }
}

function removeSoulPoisonStatuses(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
): void {
  const removed = target.removeStatuses((status) => {
    const statusId = status.statusId as string;
    return statusId === "poison" || statusId === "magicPoison" || statusId === "alcoholPoison";
  });
  for (const status of removed) {
    collector.emit({ type: "StatusRemoved", removalReason: "dispel", actionId, sourceId, targetId: target.id, sourceSkillId: status.sourceSkillId, statusId: status.statusId });
  }
}

function removeSectSeals(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  targets: readonly BattleUnit[],
  sectId: string,
): Set<UnitId> {
  const previouslySealed = new Set<UnitId>();
  for (const target of targets) {
    const removed = target.removeStatuses((status) => {
      if (!isSealTypeStatusId(status.statusId) || !statusIsDispellable(status)) return false;
      const sealSource = battle.findUnit(status.sourceId);
      const state = sealSource?.toState();
      return state?.sectId === sectId;
    });
    if (removed.length > 0) previouslySealed.add(target.id);
    emitStatusRemovals(collector, actionId, sourceId, target.id, removed, "dispel");
  }
  return previouslySealed;
}
