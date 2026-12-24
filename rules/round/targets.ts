import { starTalentEffectId } from "../star-talents";
import { flattenEffects } from "../ai-core";
import { unitSkillLevel } from "../skill-level";
import { Battle } from "../battle";
import { ghostSealTarget, isGhostCreature, isGhostSeal, isHidden, maximumTargetsFor, summonSkillTier, timeFor } from "../summon-skills";
import { getSect } from "../sects";
import { evaluateStarTalentPhysical } from "../star-talent-physical";
import { evaluateStarTalentMagic, hasMagicStarTalent } from "../star-talent-magic";
import { evaluateStarTalentSeal, starTalentSealRulesFor } from "../star-talent-seal";
import { evaluateStarTalentLingyue, lingyueAbilityKey } from "../star-talent-lingyue";
import { evaluateStarTalentSupport, isYoumingDarkAuraAbilityId } from "../star-talent-support";
import { defenseAt } from "../time";
import { BASIS_POINTS } from "../rules";
import { FORMATION_MORALE_MAX } from "../formations";
import { statusIsPositive } from "../status-classes";
import { BattleUnit, createBattleUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, BattleState, RoundOrder, StatusInstance, TargetCondition, UnitId, UnitState } from "../types";
import { containsDamageEffect, containsStatusEffect } from "./effects";
import { lingyueBattleStateOf } from "./lingyue";
import { canReceiveCelestialHealing, isCelestialHealingAbility } from "./rune-destiny";
import { isWanshouFlyStrike } from "./sect-wanshou";
import { type EventCollector, type RandomSource, TIANGONG_SUPPRESS_ABILITY_ID, actionSkillLevel, clamp, friendlyOutputSectCountFor, oppositeSide, readRoll } from "./shared";
import { starBurstTargetBonus } from "./star-burst";
import { starTalentRoll } from "./star-talent-physical";
import { hasSealNativeStarTalent } from "./star-talent-seal";
import { hasSupportStarTalentSkill } from "./star-talent-support";
import { hasSealTypeStatus, sameSkill, skillStatusAlreadyPresent } from "./status";
import { applySoulTargetPriority } from "./soul-skill-effects";
import { rollSummonChance } from "./summon-skill-effects";

interface PendingRedirect {
  index: number;
  requestedTargetId: UnitId;
  reason: "target-hidden" | "target-defeated" | "star-talent-target-priority" | "taunted";
}

/** Share the active star page's target cap with the command picker. */
export function taiyiTargetCap(
  actor: { starTalentIds?: readonly number[]; starTalentPageId?: number },
  ability: AbilityDefinition,
): number | undefined {
  if (ability.id !== "sect_qixing_fangcun_curse_script_dream_dominion") return undefined;
  return starTalentSealRulesFor(actor.starTalentIds ?? [], actor.starTalentPageId)
    .some(rule => rule.nativeSkillId === 7301) ? 3 : undefined;
}

export function resolveTargets(
  battle: Battle, actor: BattleUnit, ability: AbilityDefinition, order: RoundOrder,
  random: RandomSource, collector: EventCollector, actionId: string,
): BattleUnit[] {
  const redirects: PendingRedirect[] = [];
  const selected = selectTargets(battle, actor, ability, order, random, collector, actionId, redirects);
  const resolved = redirectSkillStatusHolders(battle, actor, ability, selected, random, collector, actionId);
  const targets = applySoulTargetPriority(battle, collector, random, actionId, actor, ability,
    ability.characterId === "zhao-linger" || ability.excludesSelf === true
      ? resolved.filter(target => target.id !== actor.id) : resolved);

  // Passive targeting can replace the provisional pick, including the primary target.
  for (const { index, requestedTargetId, reason } of redirects) {
    const target = targets[index];
    if (target && target.id !== requestedTargetId) {
      collector.emit({ type: "TargetRedirected", actionId, actorId: actor.id, requestedTargetId, forcedTargetId: target.id, reason });
    }
  }
  return targets;
}

function selectTargets(
  battle: Battle,
  actor: BattleUnit,
  ability: AbilityDefinition,
  order: RoundOrder,
  random: RandomSource,
  collector: EventCollector,
  actionId: string,
  redirects: PendingRedirect[],
): BattleUnit[] {
  const requestedTargetIds = order.targetIds ?? [];
  const visibleToActor = (unit: BattleUnit) => unit.side === actor.side
    || (!blockedByLingyueVoidGuard(actor, unit) && (!isHidden(unit) || canTargetHiddenUnit(actor, ability)));
  if (isGhostSeal(ability)) {
    const target = requestedTargetIds.map(id => battle.findUnit(id)).find(unit => unit !== undefined
      && unit.side !== actor.side && ghostSealTarget(battle.mode, unit.toState())
      && (!unit.isActive() || unit.isTargetable()) && visibleToActor(unit));
    return target === undefined ? [] : [target];
  }
  if (ability.effect?.kind === "soulFormula" && ability.effect.formula === "difu-corpse-blast") {
    if (unitSkillLevel(actor, ability.id) < 25) return [];
    const corpse = requestedTargetIds.map(id => battle.findUnit(id)).find(unit => unit?.kind === "summon"
      && unit.condition === "ghost" && isGhostCreature(unit));
    return corpse ? [corpse] : [];
  }
  if (ability.effect?.kind === "soulFormula" && ability.effect.formula === "difu-death-contract") {
    if (unitSkillLevel(actor, ability.id) < 30) return [];
    const pet = requestedTargetIds.map(id => battle.findUnit(id)).find(unit => unit?.kind === "summon"
      && unit.isActive() && unit.side === actor.side && unit.toState().summonOwnerId === actor.id);
    if (!pet || actor.starTalentBattle.difuDeathContractUsedPetIds?.includes(pet.id)) return [];
    if (pet.id.includes("-underworld-companion-") && (!hasSupportStarTalentSkill(actor, 9537)
      || (actor.starTalentBattle.difuDeathContractCompanionCooldownUntilRound ?? 0) >= battle.round)) return [];
    return [pet];
  }

  if (ability.targetSide === "none") {
    return [];
  }

  // In PVE, jindou yun targets our whole side; in PVP it takes the enemy-pet branch only when an enemy summon is explicitly clicked.
  // Keeps this round's pending queue here instead of rewriting it into a separate flee action.
  if (ability.id === "soul_qixing_fangcun_cloud-somersault") {
    const requestedTargets = (order.targetIds ?? [])
      .map((targetId) => battle.findUnit(targetId))
      .filter((target): target is BattleUnit => target !== undefined);
    const requestedOpponent = requestedTargets.find((target) => target.side !== actor.side);
    if (battle.mode === "pvp" && requestedOpponent !== undefined) {
      return requestedOpponent.kind === "summon" && requestedOpponent.isTargetable() && visibleToActor(requestedOpponent) && !requestedOpponent.hasStatus("lingyueProtection")
        ? [requestedOpponent]
        : [];
    }
    return battle.unitsOn(actor.side).filter((unit) => unit.kind !== "system" && unit.isActive());
  }

  // Dark Aura rolls once on application. While active it owns the primary slot, even for group attacks.
  const taunt = ability.targetSide === "enemy" ? actor.statuses.find(status => status.statusId === "taunted") : undefined;
  const caster = taunt && battle.findUnit(taunt.sourceId);
  const darkAura = isYoumingDarkAuraAbilityId(taunt?.sourceSkillId);
  const tauntSource = caster?.isActive() && canSelectEnemy(actor, caster, ability)
    && !caster.hasStatus("lingyueProtection") && (ability.targetKind === undefined || ability.targetKind === caster.kind)
    && (darkAura || (ability.maximumTargets === 1 && !hasSealTypeStatus(caster)))
    ? caster : undefined;
  const forcedByAura = darkAura && tauntSource !== undefined;

  // Fuhao fanjian only affects the turned summon's attack: the enemy skill is treated as our summon's for this round,
  // and still goes through the same target validation and damage resolution, with no separate AI action system.
  const counterplotted = !forcedByAura && (actor.kind === "summon" || actor.hasStatus("dungeonConfused"))
    && (actor.hasStatus("towerConfused") || actor.hasStatus("dungeonConfused"))
    && ability.targetSide === "enemy";
  let requiredSide = ability.targetSide === "ally"
    ? actor.side
    : ability.targetSide === "enemy"
      ? oppositeSide(actor.side)
      : undefined;
  if (counterplotted) {
    requiredSide = actor.side;
  }
  // Native 467 xuhu "cannot be a chosen target": enemy clicks, group candidates, random picks and retargeting all exclude it.
  const eligibleUnits = (requiredSide === undefined ? battle.units : battle.unitsOn(requiredSide))
    .filter(unit => (ability.targetKind === undefined || unit.kind === ability.targetKind)
      && !blockedByLingyueVoidGuard(actor, unit));
  if (!forcedByAura && actor.hasStatus("frenzy") && ability.id === "basicAttack") {
    const candidates = battle.units.filter((unit) => unit.id !== actor.id && unit.isTargetable() && visibleToActor(unit));
    if (candidates.length === 0) return [];
    const rollBps = readRoll(random, {
      round: battle.round, actionId, sourceId: actor.id, targetId: actor.id, checkId: "frenzy-target",
    });
    return [candidates[Math.floor(rollBps * candidates.length / BASIS_POINTS)]!];
  }
  if (!forcedByAura && (actor.hasStatus("confused") || actor.hasStatus("chaosSeal")) && ability.id === "basicAttack") {
    const candidates = battle.unitsOn(oppositeSide(actor.side))
      .filter((unit) => unit.isTargetable() && visibleToActor(unit));
    if (candidates.length === 0) return [];
    const rollBps = readRoll(random, {
      round: battle.round, actionId, sourceId: actor.id, targetId: actor.id, checkId: "confused-target",
    });
    return [candidates[Math.floor(rollBps * candidates.length / BASIS_POINTS)]!];
  }
  const alliedAttackTarget = ability.id === "basicAttack" && !counterplotted && tauntSource === undefined
    ? battle.findUnit(requestedTargetIds[0] ?? "") : undefined;
  if (alliedAttackTarget?.side === actor.side) {
    return alliedAttackTarget.id !== actor.id && alliedAttackTarget.kind !== "system" && alliedAttackTarget.isActive()
      ? [alliedAttackTarget] : [];
  }
  const initialSelectedIds = counterplotted
    ? battle.unitsOn(actor.side)
      .filter((unit) => unit.id !== actor.id && unit.kind === "summon" && unit.isTargetable())
      .sort((left, right) => left.id.localeCompare(right.id))
      .slice(0, 1)
      .map((unit) => unit.id)
    : [...requestedTargetIds];
  if (!counterplotted && tauntSource && initialSelectedIds[0] !== tauntSource.id) {
    const requestedTargetId = initialSelectedIds[0];
    if (requestedTargetId !== undefined) {
      // Swap if the caster was already a secondary target. Keep the group distinct.
      const index = initialSelectedIds.indexOf(tauntSource.id);
      if (index > 0) initialSelectedIds[index] = requestedTargetId;
      redirects.push({ index: 0, requestedTargetId, reason: "taunted" });
    }
    initialSelectedIds[0] = tauntSource.id;
  }
  const primary = battle.findUnit(initialSelectedIds[0]);
  if (primary?.hasStatus("setImmortalityPhase")) return [];
  if (primary && primary.side !== actor.side && !redirectsHiddenAttack(ability)
    && (!(ability.targetConditions ?? ["active"]).some(condition => condition === primary.condition)
      || primary.isActive() && isHidden(primary) && !visibleToActor(primary))) return [];

  const actorState = actor.toState();
  const magicStarTalentInput = {
    actor: actorState,
    talentIds: actorState.starTalentIds,
    pageId: actorState.starTalentPageId,
    abilityId: ability.id,
    ability,
    isMonsterBattle: battle.mode === "pve",
    roundNumber: battle.round,
    actorHasPaintDragonEye: (actor.starTalentBattle.paintDragonEyeUntilRound ?? 0) >= battle.round,
    donghaiTidalPierceDamageStacks: actor.starTalentBattle.donghaiTidalPierceDamageStacks ?? 0,
    donghaiThunderHammerStarTriggerUsesRemaining: actor.starTalentBattle.donghaiThunderHammerStarTriggerUsesRemaining ?? 0,
    mowangGroupNonCriticalStacks: actor.starTalentBattle.mowangGroupNonCriticalStacks ?? 0,
    mowangPoisonKillDamageStacks: actor.starTalentBattle.mowangPoisonKillDamageStacks ?? 0,
  };
  const targetConditions = ability.targetConditions ?? ["active"];
  const celestialHealing = isCelestialHealingAbility(ability);
  const validCondition = (unit: BattleUnit) => targetConditions.includes(unit.condition as TargetCondition)
    || (celestialHealing && unit.side === actor.side && canReceiveCelestialHealing(unit, battle.round));
  let selectedIds = counterplotted || tauntSource !== undefined
    ? initialSelectedIds
    : retargetUnavailableSelections(
        battle, actor, ability, initialSelectedIds, requiredSide, eligibleUnits, targetConditions, visibleToActor,
        random, redirects, actionId,
      );
  const companionOwnerId = actor.toState().summonOwnerId;
  const underworldOwner = companionOwnerId === undefined ? undefined : battle.findUnit(companionOwnerId);
  if (!counterplotted && tauntSource === undefined && ability.id === "basicAttack"
    && (actor.id.includes("-xiaotian-dog-") || actor.id.includes("-underworld-companion-ox-head-")
      && underworldOwner && hasSupportStarTalentSkill(underworldOwner, 9535))) {
    const hidden = eligibleUnits.filter(unit => unit.isTargetable() && isHidden(unit)).sort((a, b) => a.id.localeCompare(b.id))[0];
    if (hidden) selectedIds = [hidden.id];
  }
  // Wuming ducui biyou 3: with an unchanged target count, wind blade takes enemy summons first, then other valid enemies.
  // This is a target priority, not an extra attack; when an explicit choice is reordered, a replayable redirect event is kept.
  if (!forcedByAura && ability.id === "soul_wuming_gu_wind-blade"
    && (hasSealNativeStarTalent(actor, 9798) || hasSealNativeStarTalent(actor, 12211))) {
    const maximumTargetCount = (ability.maximumTargets ?? selectedIds.length) || 1;
    const selectedTargetCount = selectedIds.length || maximumTargetCount;
    const requestedCount = Math.max(1, Math.min(
      maximumTargetCount,
      selectedTargetCount,
    ));
    const prioritized = eligibleUnits
      .filter((unit) => unit.isTargetable() && visibleToActor(unit) && targetConditions.includes(unit.condition as TargetCondition))
      .sort((left, right) => {
        const leftPriority = left.kind === "summon" ? 0 : 1;
        const rightPriority = right.kind === "summon" ? 0 : 1;
        return leftPriority - rightPriority || left.id.localeCompare(right.id);
      })
      .slice(0, requestedCount)
      .map((unit) => unit.id);
    if (prioritized.length > 0) {
      if (selectedIds[0] && selectedIds[0] !== prioritized[0] && !redirects.some(entry => entry.index === 0)) {
        redirects.push({ index: 0, requestedTargetId: selectedIds[0], reason: "star-talent-target-priority" });
      }
      selectedIds = prioritized;
    }
  }
  const magicStarTalent = evaluateStarTalentMagic(magicStarTalentInput);
  const nextStarTalentBonusBps = actor.starTalentBattle.donghaiNextStarTalentTriggerBonusBps ?? 0;
  const hasNextStarTalentBonus = nextStarTalentBonusBps > 0
    && magicStarTalent.rules.some((rule) => starTalentEffectId(rule.nativeTalentId) === 9161 || starTalentEffectId(rule.nativeTalentId) === 9174);
  const starTalentExtraTargetChanceBps = clamp(
    (magicStarTalent.ability.additionalTargetChanceBps
      + (hasNextStarTalentBonus ? nextStarTalentBonusBps : 0))
      // Qianlong naohai field: doubles the chance of our longgong units triggering star power.
      * (battle.unitsOn(actor.side).some(unit => unit.isActive() && unit.hasStatus("dragonSeaDomain")) ? 2 : 1),
    0,
    BASIS_POINTS,
  );
  // Dengyun poxian: the reference game's description says "attacks pets first", so random secondary targets take summons first.
  const physicalPetPriority = ability.id === "sect_wanshou_ling_cleave_mountain_call" || ability.id === "summon_cloud_climb"
    || eligibleUnits.some(unit => unit.kind === "summon")
    && evaluateStarTalentPhysical({ actor: actorState, abilityId: ability.id, ability,
      isMonsterBattle: battle.mode === "pve", roll: (checkId, chanceBps) => checkId.endsWith(".pet-priority")
        && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id,
          Number(checkId.split(".")[1]), "pet-priority", chanceBps),
    }).damage.targetPriorityTriggered === true;
  const supportPrimary = battle.findUnit(selectedIds[0]);
  const supportStarTalent = evaluateStarTalentSupport({ actor: actorState,
    talentIds: actorState.starTalentIds,
    pageId: actorState.starTalentPageId,
    abilityId: ability.id,
    target: supportPrimary?.toState(), targetIsPet: supportPrimary?.kind === "summon",
    allies: battle.unitsOn(actor.side).map(unit => unit.toState()),
    friendlyOutputSectCount: friendlyOutputSectCountFor(battle, actor.side),
    isMonsterBattle: battle.mode === "pve", isPlayerBattle: battle.mode === "pvp" });
  const fixedTargetCount = supportStarTalent.ability.fixedTargetCount;
  const isLotusHeal = ability.id.endsWith("_rain_touch") && ability.sectId === "nanhai_putuo";
  // Lianyi always hits 2 targets; zidian 2 (9011) raises the chance of the same extra-target check.
  const lotusIntent = actor.hasStatus("lotusIntent") && (actor.starTalentBattle.putuoLotusIntentUntilRound ?? 0) >= battle.round;
  const nativeLotusExtra = isLotusHeal && (battle.mode === "pve" || lotusIntent || rollSummonChance(battle, collector, random,
    actionId, actor.id, selectedIds[0] ?? actor.id, "sect-target-count",
    2_500 + supportStarTalent.ability.extraTargetChanceBps)) ? 1 : 0;
  const additionalTargetCount = nativeLotusExtra + (ability.additionalTargetCount
    ?? 0)
    + magicStarTalent.ability.additionalTargetCount
    + supportStarTalent.ability.additionalTargetCount
    + starBurstTargetBonus(actor.activeStarBurst(battle.round), ability)
    // Pokong only raises the actual target count of the next flying strike; the status is consumed after the action and never permanently changes the skill cap.
    + (isWanshouFlyStrike(ability) && actor.hasStatus("breakAir") ? 1 : 0);
  const blockedByLingyueExplicitEnemySelection = (target: BattleUnit): boolean => (
    target.side !== actor.side
      && ability.targetSide === "enemy"
      && (target.hasStatus("lingyueVoidGuard") || target.hasStatus("lingyueProtection"))
  );
  const validSelectedTargetIds = selectedIds.filter((targetId) => {
    const target = battle.findUnit(targetId);
    return target !== undefined
      && (requiredSide === undefined || target.side === requiredSide)
      && validCondition(target)
      && (ability.id !== "summon_ink_conservation" || target.id !== actor.id)
      // Native 475 huyou cannot be an explicit enemy click target, but group auto-candidates can still hit it; 467 xuhu is excluded from candidates entirely.
      && !blockedByLingyueExplicitEnemySelection(target)
      && visibleToActor(target);
  });
  // An enemy command that clicks xuhu or huyou is rejected outright, so a player's clicked target is never silently changed to another unit.
  if (selectedIds.some((targetId) => {
    const target = battle.findUnit(targetId);
    return target !== undefined && blockedByLingyueExplicitEnemySelection(target);
  })) {
    return [];
  }

  // Zhenxie biyou 1/3: when xiangmo ta clicks a pet, add an enemy pet; biyou 3 adds a pet even when the main target
  // is a hero, preferring the highest strength/magic points. The catalog's maximum target count
  // is the base skill value; star-talent extra targets are decided here first, and later status effects handle
  // duration by target position.
  if (ability.id === TIANGONG_SUPPRESS_ABILITY_ID && validSelectedTargetIds.length > 0) {
    const primary = battle.findUnit(validSelectedTargetIds[0]!);
    const extraOnPetTarget = primary?.kind === "summon"
      && (hasSealNativeStarTalent(actor, 11413) || hasSealNativeStarTalent(actor, 11426));
    const extraAlways = hasSealNativeStarTalent(actor, 11415) || hasSealNativeStarTalent(actor, 11428);
    if (primary !== undefined && (extraOnPetTarget || extraAlways)) {
      const extra = eligibleUnits
        .filter((candidate) => candidate.id !== primary.id
          && candidate.side !== actor.side
          && candidate.kind === "summon"
          && candidate.isTargetable()
          && targetConditions.includes(candidate.condition as TargetCondition)
          && visibleToActor(candidate))
        .sort((left, right) => {
          const leftPoints = Math.max(left.toState().attributePoints?.strength ?? 0,
            left.toState().attributePoints?.intellect ?? 0);
          const rightPoints = Math.max(right.toState().attributePoints?.strength ?? 0,
            right.toState().attributePoints?.intellect ?? 0);
          return rightPoints - leftPoints || left.id.localeCompare(right.id);
        })[0];
      if (extra !== undefined) return [primary, extra];
    }
  }

  // Biyou 2's "talisman mark" only recognizes spellMarked written by the leifa talisman skill in the current battle state,
  // keeping sourceSkillId/sourceId as evidence; the abstract
  // fangcunMark is not treated as an attackable mark. Each extra candidate target rolls 30% independently.
  const isShenxiaoLeiFa = ability.id === "sect_qixing_fangcun_curse_script_star_bolt";
  const isTaiyiShenLei = ability.id === "sect_qixing_fangcun_curse_script_dream_dominion";
  const sealTalentEvaluation = isShenxiaoLeiFa
    ? evaluateStarTalentSeal({
      actor: actorState,
      talentIds: actorState.starTalentIds,
      pageId: actorState.starTalentPageId,
      abilityId: ability.id,
      ability,
    })
    : undefined;
  const taiyiMaximumTargets = taiyiTargetCap(actorState, ability);
  const maximumTargetsForThisAbility = (value: number): number => taiyiMaximumTargets === undefined
    ? value
    : Math.min(value, taiyiMaximumTargets);
  const hasShenxiaoExtraMarkTalent = sealTalentEvaluation?.rules.some((rule) => starTalentEffectId(rule.nativeTalentId) === 11210) === true;
  const shenxiaoExtraTargetIds: UnitId[] = [];
  // Leifa zhengdao: shenxiao leifa attacks every target on the field carrying a talisman mark.
  if (isShenxiaoLeiFa && actor.hasStatus("thunderOath") && validSelectedTargetIds.length > 0) {
    shenxiaoExtraTargetIds.push(...eligibleUnits.filter((candidate) => !selectedIds.includes(candidate.id)
      && candidate.side !== actor.side && candidate.isTargetable()
      && targetConditions.includes(candidate.condition as TargetCondition) && visibleToActor(candidate)
      && candidate.statuses.some((status) => isFangcunSpellMark(status))).map((candidate) => candidate.id));
  } else if (isShenxiaoLeiFa && hasShenxiaoExtraMarkTalent && validSelectedTargetIds.length > 0) {
    const markedCandidates = eligibleUnits.filter((candidate) => (
      !selectedIds.includes(candidate.id)
        && candidate.side !== actor.side
        && candidate.isTargetable()
        && targetConditions.includes(candidate.condition as TargetCondition)
        && visibleToActor(candidate)
        && candidate.statuses.some((status) => isFangcunSpellMarkFrom(status, actor.id))
    ));
    for (const candidate of markedCandidates) {
      const targetEvaluation = evaluateStarTalentSeal({
        actor: actorState,
        talentIds: actorState.starTalentIds,
        pageId: actorState.starTalentPageId,
        abilityId: ability.id,
        ability,
        target: candidate.toState(),
        abilityIsShenxiaoLeiFa: true,
        targetHasFangcunMark: true,
        roll: (checkId, probabilityBps) => {
          const rollBps = readRoll(random, {
            round: battle.round,
            actionId,
            sourceId: actor.id,
            targetId: candidate.id,
            checkId: checkId as `star-talent.${string}`,
          });
          const success = rollBps < probabilityBps;
          collector.emit({
            type: "ChanceRolled",
            actionId,
            sourceId: actor.id,
            targetId: candidate.id,
            checkId: checkId as `star-talent.${string}`,
            probabilityBps,
            rollBps,
            success,
          });
          return success;
        },
      });
      if (targetEvaluation.hooks.some((hook) => hook.event === "fangcun-shenxiao-extra-marked-target-attack")) {
        shenxiaoExtraTargetIds.push(candidate.id);
      }
    }
  }
  const lotusPetExtra = supportStarTalent.rules.some(rule => rule.nativeSkillId === 9003)
    && supportPrimary?.kind === "summon"
    && ["sect_nanhai_putuo_spring_rain_rain_touch", "sect_nanhai_putuo_compassion_rain_touch"].includes(ability.id);

  // Jinghua zhanying picks the lowest current HP when it actually acts; the client's click cannot override this passive.
  if (actor.hasSummonSkill("mirror-flower-shadow") && ability.targetSide === "enemy"
    && ability.tags.includes("spell") && containsDamageEffect(ability.effect) && !counterplotted && tauntSource === undefined) {
    return eligibleUnits.filter(target => target.isTargetable()
      && targetConditions.includes(target.condition as TargetCondition)
      && visibleToActor(target))
      .sort((left, right) => left.hp - right.hp || left.id.localeCompare(right.id))
      .slice(0, maximumTargetsForThisAbility(maximumTargetsFor(actor, ability)));
  }
  // Yaoguang zhuiying rolls once by growth level; on success this spell retargets to the lowest current HP.
  if (actor.hasSummonSkill("yaoguang-chase") && ability.targetSide === "enemy"
    && ability.tags.includes("spell") && containsDamageEffect(ability.effect) && !counterplotted && tauntSource === undefined
    && rollSummonChance(battle, collector, random, actionId, actor.id, actor.id, "summon.yaoguang-chase",
      actor.effectiveStats().summonYaoguangChaseChanceBps ?? 0)) {
    return eligibleUnits.filter(target => target.isTargetable()
      && targetConditions.includes(target.condition as TargetCondition)
      && visibleToActor(target))
      .sort((left, right) => left.hp - right.hp || left.id.localeCompare(right.id))
      .slice(0, maximumTargetsForThisAbility(maximumTargetsFor(actor, ability)));
  }
  const isDonghaiGroupSpell = actorState.sectId === "donghai_longgong"
    && ability.sectId === "donghai_longgong"
    && ability.targetSide === "enemy"
    && ability.maximumTargets > 1
    && ability.tags.includes("spell");
  const isPutuoSpringRainFormula = ability.id === "soul_nanhai_putuo_spring-rain";
  const starBurstTriggered = actor.activeStarBurst(battle.round) === "donghai_longgong/tidal_wave";
  const magicLowMpPriorityTargetIds = isDonghaiGroupSpell
    ? eligibleUnits
      .filter((target) => (
        target.side !== actor.side
          && targetConditions.includes(target.condition as TargetCondition)
          && target.isTargetable()
          && visibleToActor(target)
      ))
      .filter((target) => evaluateStarTalentMagic({
        ...magicStarTalentInput,
        target: target.toState(),
        isPrimaryTarget: target.id === selectedIds[0],
        targetCurrentMpBps: Math.floor(target.mp * BASIS_POINTS / Math.max(1, target.baseStats.maxMp)),
      }).ability.targetPriorityKind === "low-mp")
      .sort((left, right) => (
        left.mp / Math.max(1, left.baseStats.maxMp) - right.mp / Math.max(1, right.baseStats.maxMp)
        || left.id.localeCompare(right.id)
      ))
      .map((target) => target.id)
    : [];
  // The seven-target high-tier skill already has a fixed target contract.
  const hasAdditionalTarget = (isDonghaiGroupSpell || isPutuoSpringRainFormula)
    && (isPutuoSpringRainFormula || ability.maximumTargets < 7)
    && validSelectedTargetIds.length > 0
    && (isPutuoSpringRainFormula
      || starBurstTriggered
      || starTalentExtraTargetChanceBps > 0
      || magicStarTalent.damage.extraTargetChanceBps > 0);
  let additionalTargetCountFromRoll = 0;
  let fangcunTaiyiExtraTargetCount = 0;
  if (isTaiyiShenLei && validSelectedTargetIds.length > 0) {
    const taiyiEvaluation = evaluateStarTalentSeal({
      actor: actorState,
      talentIds: actorState.starTalentIds,
      pageId: actorState.starTalentPageId,
      abilityId: ability.id,
      ability,
      abilityIsTaiyiShenLei: true,
      fangcunDefeatedHeroTargetCount: actor.starTalentBattle.fangcunTaiyiDefeatedHeroTargetIds?.length ?? 0,
      roll: (checkId, probabilityBps) => {
        const rollBps = readRoll(random, {
          round: battle.round,
          actionId,
          sourceId: actor.id,
          targetId: validSelectedTargetIds[0],
          checkId: checkId as `star-talent.${string}`,
        });
        const success = rollBps < probabilityBps;
        collector.emit({
          type: "ChanceRolled",
          actionId,
          sourceId: actor.id,
          targetId: validSelectedTargetIds[0],
          checkId: checkId as `star-talent.${string}`,
          probabilityBps,
          rollBps,
          success,
        });
        return success;
      },
    });
    if (taiyiEvaluation.hooks.some((hook) => hook.event === "fangcun-taiyi-extra-target")) {
      fangcunTaiyiExtraTargetCount = 1;
    }
  }
  if (lotusPetExtra && validSelectedTargetIds.length > 0) {
    const primary = battle.getUnit(validSelectedTargetIds[0]);
    const extras = eligibleUnits.filter(unit => unit.id !== primary.id && unit.kind === "summon"
      && targetConditions.includes(unit.condition as TargetCondition))
      .sort((left, right) => left.hp / left.baseStats.maxHp - right.hp / right.baseStats.maxHp || left.id.localeCompare(right.id));
    return [primary, ...extras.slice(0, 2 + nativeLotusExtra)];
  }
  if (hasAdditionalTarget) {
    const targetId = validSelectedTargetIds[0] ?? actor.id;
    // Keep the old unified event first so existing replays and test random sequences do not change; the star-talent event reuses the same roll.
    const probabilityBps = isPutuoSpringRainFormula
      ? 2_500
      : starBurstTriggered
        ? BASIS_POINTS
        : starTalentExtraTargetChanceBps;
    if (probabilityBps > 0) {
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: actor.id,
        targetId,
        checkId: "sect-target-count",
      });
      const success = rollBps < probabilityBps;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId: actor.id,
        targetId,
        checkId: "sect-target-count",
        probabilityBps,
        rollBps,
        success,
      });
      if (starTalentExtraTargetChanceBps > 0 && !isPutuoSpringRainFormula) {
        collector.emit({
          type: "ChanceRolled",
          actionId,
          sourceId: actor.id,
          targetId,
          checkId: "star-talent.7701.extra-target",
          probabilityBps,
          rollBps,
          success,
        });
        if (hasNextStarTalentBonus) {
          // 9161/9174 only boost the next star-talent attempt; a failure still counts as consumed by this cast.
          actor.starTalentBattle.donghaiNextStarTalentTriggerBonusBps = 0;
        }
      }
      if (success) additionalTargetCountFromRoll += 1 + magicStarTalent.ability.starForceAdditionalTargetCount;
    }

    // Chengguang 2 is a separate extra-target check; evaluateStarTalentMagic gets
    // one roll here only and never rerolls in the later victim loop.
    if (magicStarTalent.damage.extraTargetChanceBps > 0) {
      const extraMagicStarTalent = evaluateStarTalentMagic({
        ...magicStarTalentInput,
        roll: (checkId, chanceBps) => {
          const rollBps = readRoll(random, {
            round: battle.round,
            actionId,
            sourceId: actor.id,
            targetId,
            checkId: checkId as `star-talent.${string}`,
          });
          const success = rollBps < chanceBps;
          collector.emit({
            type: "ChanceRolled",
            actionId,
            sourceId: actor.id,
            targetId,
            checkId: checkId as `star-talent.${string}`,
            probabilityBps: chanceBps,
            rollBps,
            success,
          });
          return success;
        },
      });
      if (extraMagicStarTalent.damage.extraTargetTriggered === true) additionalTargetCountFromRoll += 1;
    }
  }
  const illusionExtraTargetCount = battle.mode === "pve" && ability.id === "sect_zhenyuan_wuzhuang_heavenly_seal_illusion_spell" ? 1 : 0;
  const extraTargetCount = Math.max(0, additionalTargetCount)
    + additionalTargetCountFromRoll
    + fangcunTaiyiExtraTargetCount
    + skillLevelTargetBonus(battle, actor, ability, validSelectedTargetIds[0])
    + illusionExtraTargetCount;
  // Lingyue group supports keep the clicked first target; the server fills the rest by skill level and star talents.
  // Damage-dealer priority must be consumed here, not left only in the node evaluation fields.
  const lingyueKey = lingyueAbilityKey(ability.id);
  if (ability.sectId === "lingyue" && ability.targetSide === "ally" && lingyueKey !== undefined
    && ["shield", "fox", "moonStrike", "moonGuard", "dance", "spring", "jadeHeal", "moonChain", "voidGuard"].includes(lingyueKey)) {
    const candidates = eligibleUnits.filter(validCondition);
    const primary = candidates.find(target => target.id === validSelectedTargetIds[0]);
    if (primary === undefined) return [];
    const evaluation = evaluateStarTalentLingyue({
      actor: actorState, abilityId: ability.id, ability,
      pageId: actorState.starTalentPageId, talentIds: actorState.starTalentIds,
      state: lingyueBattleStateOf(actor), roundNumber: battle.round,
      friendlyOutputSectCount: friendlyOutputSectCountFor(battle, actor.side),
      starBurstActive: actor.activeStarBurst(battle.round)?.startsWith("lingyue/") === true,
    });
    const outputPriority = evaluation.targetPriorityKind === "output" || lingyueKey === "moonStrike";
    const isOutput = (target: BattleUnit): boolean => {
      const state = target.toState();
      const role = state.kind === "hero" ? getSect(state.sectId)?.role : state.kind === "summon" ? state.role : undefined;
      if (role !== undefined) return role === "physical" || role === "spell";
      if (state.kind !== "summon") return false;
      const points = state.attributePoints;
      return Math.max(points?.strength ?? 0, points?.intellect ?? 0)
        > Math.max(points?.vitality ?? 0, points?.guard ?? 0, points?.agility ?? 0);
    };
    // Yueyou's extra targets are only heroes of damage sects.
    const remaining = candidates.filter(target => target.id !== primary.id
      && (lingyueKey !== "voidGuard" || target.kind === "hero" && isOutput(target))).sort((left, right) => {
      if (outputPriority && isOutput(left) !== isOutput(right)) return isOutput(left) ? -1 : 1;
      if (lingyueKey === "moonGuard") return right.effectiveStats().speed - left.effectiveStats().speed || left.id.localeCompare(right.id);
      if (lingyueKey === "dance") {
        const a = left.effectiveStats(); const b = right.effectiveStats();
        return Math.max(b.physicalAttack, b.magicAttack) - Math.max(a.physicalAttack, a.magicAttack) || left.id.localeCompare(right.id);
      }
      return left.hp / left.baseStats.maxHp - right.hp / right.baseStats.maxHp || left.id.localeCompare(right.id);
    });
    const count = maximumTargetsForThisAbility(groupSpellTargetCount(battle, actor, ability, candidates.length, primary) + extraTargetCount);
    const targets = [primary, ...remaining.slice(0, Math.max(0, count - 1))];
    return targets.length < (ability.minimumTargets ?? 0) ? [] : targets;
  }
  if (ability.targetSelection !== undefined) {
    const candidates = eligibleUnits.filter((target) => (
      targetConditions.includes(target.condition as TargetCondition)
      && (target.side === actor.side || target.isTargetable() && visibleToActor(target))
      // Group-skill auto-candidates can hit huyou/xuhu units.
    ));
    if (ability.targetSelection === "all-allies" || ability.targetSelection === "all-enemies") {
      // Explicitly clicking xuhu voids the whole command; all-target skills without a clicked target still take targets from the candidate set.
      if (selectedIds.length > 0 && validSelectedTargetIds.length === 0) return [];
      if (forcedByAura) candidates.sort((a, b) => Number(b === tauntSource) - Number(a === tauntSource));
      return candidates.length < (ability.minimumTargets ?? 0) ? [] : candidates;
    }
    let targetCount = isPutuoSpringRainFormula
      ? Math.min(2, maximumTargetsForThisAbility(maximumTargetsFor(actor, ability)))
      : maximumTargetsForThisAbility(maximumTargetsFor(actor, ability));
    if (fixedTargetCount !== undefined) {
      targetCount = Math.min(fixedTargetCount, maximumTargetsForThisAbility(maximumTargetsFor(actor, ability)));
    } else if (ability.targetSelection === "selected-plus-random" || ability.targetsBySkillLevel !== undefined) {
      targetCount = maximumTargetsForThisAbility(groupSpellTargetCount(
        battle,
        actor,
        ability,
        candidates.length,
        battle.findUnit(validSelectedTargetIds[0]),
      ));
    }
    // Clicked first target plus random fill: the target count is rolled within the configured range; with too few enemies, resolve with those present.
    if (ability.targetSelection === "selected-plus-random" && ability.randomTargetCount !== undefined) {
      const availableMaximum = Math.min(ability.randomTargetCount.maximum, candidates.length);
      const availableMinimum = Math.min(ability.randomTargetCount.minimum, availableMaximum);
      const targetId = validSelectedTargetIds[0] ?? actor.id;
      const rollBps = readRoll(random, {
        round: battle.round, actionId, sourceId: actor.id, targetId, checkId: "sect-target-count",
      });
      targetCount = availableMinimum + Math.floor(rollBps * (availableMaximum - availableMinimum + 1) / BASIS_POINTS);
      collector.emit({
        type: "TargetCountRolled", actionId, sourceId: actor.id, targetId,
        minimum: availableMinimum, maximum: availableMaximum, rollBps, targetCount,
      });
    }
    if (fixedTargetCount === undefined) {
      targetCount = maximumTargetsForThisAbility(
        targetCount + Math.max(0, additionalTargetCount) + additionalTargetCountFromRoll + illusionExtraTargetCount,
      );
    }
    if (ability.targetSelection === "selected-plus-lowest-hp-ratio") {
      const primary = candidates.find((target) => target.id === validSelectedTargetIds[0]);
      if (primary === undefined) return [];
      // Only the primary is selected. Star River prefers lowest current HP.
      const remaining = candidates.filter((target) => target.id !== primary.id)
        .sort((left, right) => (
          (ability.nativeSkillId === 1712 ? left.hp - right.hp : left.hp / left.baseStats.maxHp - right.hp / right.baseStats.maxHp)
          || left.id.localeCompare(right.id)
        ));
      const targets = [primary, ...remaining.slice(0, targetCount - 1)];
      return targets.length < (ability.minimumTargets ?? 0) ? [] : targets;
    }
    if (ability.targetSelection !== "selected-plus-random") {
      if (selectedIds.length > 0 && validSelectedTargetIds.length === 0) return [];
      const rule = ability.targetSelection;
      candidates.sort((left, right) => (
        allyTargetScore(battle, left, rule) - allyTargetScore(battle, right, rule)
        || left.id.localeCompare(right.id)
      ));
      const primary = (ability.sectId === "wuliang" && ability.label === "伽蓝战气"
        || ability.sectId === "nanhai_putuo" && ability.label === "灵耀九州")
        ? candidates.find(target => target.id === validSelectedTargetIds[0]) : undefined;
      const targets = primary === undefined ? candidates.slice(0, targetCount)
        : [primary, ...candidates.filter(target => target.id !== primary.id).slice(0, targetCount - 1)];
      return targets.length < (ability.minimumTargets ?? 0) ? [] : targets;
    }
    // Only the main target is clickable; second and third targets from the client cannot lock the random secondary targets.
    const primary = candidates.find((target) => target.id === validSelectedTargetIds[0]);
    if (primary === undefined) return [];
    const targets = [primary];
    const remaining = candidates.filter(target => target.id !== primary.id
      && (ability.id !== "summon_charging_assault" || target.hasTrait("summon.conjured")))
      .sort((left, right) => left.id.localeCompare(right.id));
    // Hualong dianjing hits low-mana targets first; nuhai zidian 3 has a 30% chance to hit a unit that entered mid-battle first.
    const starPriorityIds = magicLowMpPriorityTargetIds.length > 0 ? magicLowMpPriorityTargetIds
      : ability.id === "sect_donghai_longgong_deep_current_tidal_barrage" && hasMagicStarTalent(actor, 9142)
        && remaining.some(unit => unit.entryRound > 1)
        && starTalentRoll(battle, collector, random, actionId, actor.id, primary.id, 9142, "late-entry-priority", 3_000)
        ? remaining.filter(unit => unit.entryRound > 1).map(unit => unit.id) : [];
    while (targets.length < targetCount && remaining.length > 0) {
      const preferred = remaining.find(unit => unit.id === starPriorityIds.find(id => remaining.some(other => other.id === id)));
      if (preferred !== undefined) {
        targets.push(preferred);
        remaining.splice(remaining.indexOf(preferred), 1);
        continue;
      }
      if (physicalPetPriority) {
        const petIndex = remaining.findIndex(unit => unit.kind === "summon");
        if (petIndex >= 0) {
          targets.push(remaining.splice(petIndex, 1)[0]);
          continue;
        }
      }
      // Yujun tongzui: besides the chosen target, prefers players.
      const heroIndex = ability.nativeSkillId === 3417 ? remaining.findIndex(unit => unit.kind === "hero") : -1;
      if (heroIndex >= 0) {
        targets.push(remaining.splice(heroIndex, 1)[0]);
        continue;
      }
      const rollBps = readRoll(random, {
        round: battle.round, actionId, sourceId: actor.id, targetId: primary.id,
        checkId: "group-target", hitIndex: targets.length,
      });
      const index = Math.floor(rollBps * remaining.length / BASIS_POINTS);
      targets.push(remaining.splice(index, 1)[0]);
    }
    if (supportStarTalent.hooks.some(hook => hook.event === "difu-dark-aura-extra-nonhero")
      && targets.length < maximumTargetsForThisAbility(targets.length + 1)) {
      const extra = remaining.filter(unit => unit.kind !== "hero")
        .sort((left, right) => right.effectiveStats().speed - left.effectiveStats().speed || left.id.localeCompare(right.id))[0];
      if (extra) targets.push(extra);
    }
    return targets.length < (ability.minimumTargets ?? 0) ? [] : targets;
  }
  // Extra-target rules add only their advertised count to the valid requested targets.
  // They must not fill unused positions up to the skill's full target cap.
  let maximumTargets = fixedTargetCount !== undefined
    ? Math.min(fixedTargetCount, maximumTargetsForThisAbility(maximumTargetsFor(actor, ability)))
    : ability.id === "set_dragon_scale_blessing"
    ? maximumTargetsForThisAbility(maximumTargetsFor(actor, ability))
    : maximumTargetsForThisAbility(
      Math.min(new Set(validSelectedTargetIds).size, maximumTargetsFor(actor, ability))
        + extraTargetCount + shenxiaoExtraTargetIds.length,
    );
  const minimumTargets = taiyiMaximumTargets === undefined
    ? ability.minimumTargets ?? 0
    : 1;
  const randomTargetCount = ability.randomTargetCount;
  const uniqueValidSelectedTargetIds = [...new Set(validSelectedTargetIds)];
  if (taiyiMaximumTargets !== undefined) {
    if (!uniqueValidSelectedTargetIds.length) return [];
    maximumTargets = taiyiMaximumTargets;
  } else if (randomTargetCount !== undefined) {
    const targetRangeMaximum = ability.maximumTargets;
    // With fewer enemies left than the range minimum, all of them are enough.
    const available = eligibleUnits.filter(unit => canSelectEnemy(actor, unit)).length;
    const rangeMinimum = clamp(Math.floor(Math.min(randomTargetCount.minimum, available)), 1, targetRangeMaximum);
    const rangeMaximum = clamp(Math.floor(randomTargetCount.maximum), rangeMinimum, targetRangeMaximum);
    if (uniqueValidSelectedTargetIds.length < rangeMinimum) {
      return [];
    }

    const availableMaximum = Math.min(rangeMaximum, uniqueValidSelectedTargetIds.length);
    const availableMinimum = Math.min(rangeMinimum, availableMaximum);
    const targetId = uniqueValidSelectedTargetIds[0] ?? actor.id;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: actor.id,
      targetId,
      checkId: "sect-target-count",
    });
    const targetCount = availableMinimum + Math.floor(
      rollBps * (availableMaximum - availableMinimum + 1) / BASIS_POINTS,
    );
    collector.emit({
      type: "TargetCountRolled",
      actionId,
      sourceId: actor.id,
      targetId,
      minimum: availableMinimum,
      maximum: availableMaximum,
      rollBps,
      targetCount,
    });
    maximumTargets = maximumTargetsForThisAbility(targetCount + fangcunTaiyiExtraTargetCount);
  }
  const seen = new Set<UnitId>();
  const targets: BattleUnit[] = [];
  let explicitTargetFound = false;
  const isDragonBlessing = ability.id === "set_dragon_scale_blessing";

  const candidateIds = isDragonBlessing
    ? eligibleUnits.map((unit) => unit.id)
    : taiyiMaximumTargets === undefined && fixedTargetCount === undefined && extraTargetCount <= 0 && shenxiaoExtraTargetIds.length === 0
      && magicLowMpPriorityTargetIds.length === 0
      ? selectedIds
    : [
        ...(forcedByAura ? [tauntSource.id] : []),
        ...magicLowMpPriorityTargetIds,
        ...selectedIds,
        ...shenxiaoExtraTargetIds,
        ...eligibleUnits
          .filter((unit) => !selectedIds.includes(unit.id) && !shenxiaoExtraTargetIds.includes(unit.id))
          .sort((left, right) => {
            if (physicalPetPriority && left.kind !== right.kind) {
              if (left.kind === "summon") return -1;
              if (right.kind === "summon") return 1;
            }
            // Zhouhun star burst: shenxiao leifa extra targets prefer units without a talisman mark.
            if (actor.activeStarBurst(battle.round) === "qixing_fangcun/curse_script" && isShenxiaoLeiFa) {
              const leftMarked = left.statuses.some((status) => status.statusId === "spellMarked");
              const rightMarked = right.statuses.some((status) => status.statusId === "spellMarked");
              if (leftMarked !== rightMarked) return leftMarked ? 1 : -1;
            }
            if (supportStarTalent.ability.targetPriorityKind === "lower-physical-defense") {
              return left.effectiveStats().physicalDefense - right.effectiveStats().physicalDefense
                || left.id.localeCompare(right.id);
            }
            if (supportStarTalent.ability.targetPriorityKind === "lower-magic-attack") {
              return left.effectiveStats().magicAttack - right.effectiveStats().magicAttack
                || left.id.localeCompare(right.id);
            }
            // Chunyu star burst: extra targets of revive spells are filled by speed from high to low; this is also the default order.
            const speedDifference = right.effectiveStats().speed - left.effectiveStats().speed;
            return speedDifference !== 0 ? speedDifference : left.id.localeCompare(right.id);
          })
          .map((unit) => unit.id),
      ];

  for (const targetId of candidateIds) {
    if (seen.has(targetId)) {
      continue;
    }
    seen.add(targetId);

    const target = battle.findUnit(targetId);
    if (!target) {
      continue;
    }

    if (
      (requiredSide !== undefined && target.side !== requiredSide)
      || (ability.targetKind !== undefined && target.kind !== ability.targetKind)
      || ability.nativeSkillId === 3104 && target.kind !== "summon" && target.isPlayerCharacter()
      || ability.nativeSkillId === 1202 && !target.isPlayerCharacter() && target.kind !== "summon"
      || ability.nativeSkillId === 1201 && target.rage < 50
      || !validCondition(target)
    ) {
      continue;
    }

    if (target.side !== actor.side) {
      if (!target.isTargetable() && !(target.condition === "ghost" && targetConditions.includes("ghost"))) {
        continue;
      }
      if (isHidden(target) && !visibleToActor(target)) {
        continue;
      }
    }

    if (ability.id === "useItem" && ability.targetSide !== "enemy" && target.kind === "system") {
      continue;
    }

    targets.push(target);
    if (selectedIds.includes(target.id)) {
      explicitTargetFound = true;
    }
    if (targets.length === maximumTargets) {
      break;
    }
  }

  if (!isDragonBlessing && selectedIds.length > 0 && !explicitTargetFound && magicLowMpPriorityTargetIds.length === 0) {
    return [];
  }
  return targets.length < minimumTargets ? [] : targets;
}

// These formulas deal damage inside their own resolvers. Tags alone cannot
// distinguish mixed attacks from control skills such as Swallow Return.
const damagingFormulas = new Set([
  "tiangong-thunder-shock", "tiangong-chaos-slash", "tiangong-thunder-wrath", "lingxiao-thunder-tribulation",
  "wind-blessing", "wuming-cloud-triple", "wuming-soul-slash", "difu-life-death-judgment",
  "tiance-golden-iron-warhorse", "tiance-thousand-mile-charge", "lingxiao-tiangong-seal-demon-slash",
  "lingxiao-tiangong-soul-chaser", "lingxiao-tiangong-soul-seizing-curse", "lingxiao-tiangong-lock-spirit-tactic",
  "lingxiao-tiangong-heaven-eye", "wanshou-ling-blood-devour", "wanshou-ling-war-eight-directions",
  "wanshou-ling-lion-king-roar", "wanshou-ling-sky-flash", "tianmo-li-shadow-flash",
  "wuming-gu-annihilation", "wuming-gu-relocation-blade", "wuming-gu-void-shadow", "wuming-gu-wind-blade",
  "guigu-firefly", "guigu-slow_rock", "guigu-thunder_crossbow", "guigu-heart_lock", "nascent-front-blade",
]);

export function redirectsHiddenAttack(ability: AbilityDefinition): boolean {
  const conditions = ability.targetConditions ?? ["active"];
  if ((ability.targetSide !== "enemy" && ability.targetSide !== "any")
    || !conditions.includes("active")) return false;
  return ability.id === "character_han_lingsha_tomb_charm" || ability.id === "useItem"
    || flattenEffects(ability.effect).some(effect =>
      effect.kind === "damage" || effect.kind === "multiDamage" || effect.kind === "twoStageDamage"
      || effect.kind === "fixedDamage" || effect.kind === "poisonDetonate" || effect.kind === "sunMoonHarmony"
      || effect.kind === "drain" && effect.resource === "hp"
      || effect.kind === "zhenmoBossSkill" && effect.skill !== "xunfeng"
      || effect.kind === "starBossSkill" && ["multiHit", "groupSpell", "groupPhysical", "guxing", "chengtian",
        "fixedGroup", "currentHpStrike", "maxHpStrike", "weather"].includes(effect.skill)
      || effect.kind === "soulFormula" && damagingFormulas.has(effect.formula));
}

function retargetUnavailableSelections(
  battle: Battle,
  actor: BattleUnit,
  ability: AbilityDefinition,
  selectedIds: readonly UnitId[],
  requiredSide: BattleUnit["side"] | undefined,
  eligibleUnits: readonly BattleUnit[],
  targetConditions: readonly TargetCondition[],
  canSee: (target: BattleUnit) => boolean,
  random: RandomSource,
  redirects: PendingRedirect[],
  actionId: string,
): readonly UnitId[] {
  if (!targetConditions.includes("active")) {
    return selectedIds;
  }
  const reasons = selectedIds.map(id => {
    const target = battle.findUnit(id);
    if (!target || (requiredSide !== undefined && target.side !== requiredSide)) return;
    if (target.side === actor.side && canReceiveCelestialHealing(target, battle.round)
      && isCelestialHealingAbility(ability)) return;
    if (!target.isActive()) return targetConditions.length === 1 && (target.side === actor.side || redirectsHiddenAttack(ability))
      ? "target-defeated" : undefined;
    if (target.side !== actor.side && isHidden(target) && eligibleUnits.includes(target) && target.isTargetable()
      && !target.hasStatus("lingyueProtection") && redirectsHiddenAttack(ability) && !canSee(target)) return "target-hidden";
  });
  if (!reasons.some(Boolean)) return selectedIds;
  const taken = new Set<UnitId>(selectedIds);
  const candidates = eligibleUnits
    .filter((unit) => (
      !taken.has(unit.id)
      && !(ability.id === "useItem" && ability.targetSide !== "enemy" && unit.kind === "system")
      && unit.condition === "active"
      && unit.isTargetable()
      && (!ability.excludesSelf || unit.id !== actor.id)
      && (ability.id !== "summon_ink_conservation" || unit.id !== actor.id)
      && (ability.characterId !== "zhao-linger" || unit.id !== actor.id)
      && (ability.targetSide !== "any" || unit.side !== actor.side)
      && (unit.side === actor.side || (!unit.hasStatus("lingyueProtection") && canSee(unit)))
    ))
    .sort((left, right) => left.id.localeCompare(right.id));
  return selectedIds.map((id, index) => {
    const reason = reasons[index];
    if (!reason || candidates.length === 0) {
      return id;
    }
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: actor.id,
      targetId: id,
      checkId: reason === "target-hidden" ? "retarget-hidden" : "retarget-defeated",
    });
    const replacement = candidates.splice(Math.floor(rollBps * candidates.length / BASIS_POINTS), 1)[0];
    redirects.push({ index, requestedTargetId: id, reason });
    return replacement.id;
  });
}

/** Skills that only give allies normal buffs and whose effect lives in its own branch: sanshi jiachi, leihuo buru, shuitu buqin, longxian, guiyin shu. */
const NATIVE_BUFF_SKILL_IDS: ReadonlySet<number> = new Set([1221, 2209, 2211, 2302, 3310]);

/**
 * Returns a check for whether a unit already has a normal buff from this skill, or undefined when the skill gives allies no normal buff.
 * Skills that revive or dispel (qingjing puti, jingxin shu and others) do not redirect; special buffs (divine skills) and stacking statuses are not limited.
 */
function buffHolderCheck(ability: AbilityDefinition): ((unit: BattleUnit) => boolean) | undefined {
  if (ability.targetSide !== "ally" || (ability.targetConditions ?? ["active"]).some((condition) => condition !== "active")) return undefined;
  if (ability.nativeSkillId !== undefined && NATIVE_BUFF_SKILL_IDS.has(ability.nativeSkillId)) {
    return (unit) => unit.statuses.some((status) => sameSkill(status.sourceSkillId, ability.id) && statusIsPositive(status));
  }
  const effects = flattenEffects(ability.effect);
  if (effects.some((effect) => effect.kind === "cleanse" || effect.kind === "revive")) return undefined;
  const buffs = effects.filter((effect): effect is Extract<AbilityEffect, { kind: "status" }> => (
    effect.kind === "status" && effect.applyTo !== "source" && statusIsPositive(effect)));
  return buffs.length === 0 ? undefined
    : (unit) => buffs.some((buff) => skillStatusAlreadyPresent(unit, buff, ability.id, ability));
}

/**
 * When a target (clicked or auto-filled) of a skill that gives allies normal buffs (qielan zhanqi, luohan jinshen, lianhua dushi,
 * lingyao jiuzhou, wuzhen and others) already has the skill's status, each such target is randomly redirected to a unit on our side
 * that lacks the status, is alive and selectable, and is not already a target of this cast (WEGO setting).
 * With no unit to redirect to, the original target stays and the status entry rules the skill has no effect on it.
 */
function redirectSkillStatusHolders(
  battle: Battle,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  collector: EventCollector,
  actionId: string,
): BattleUnit[] {
  const holds = buffHolderCheck(ability);
  if (holds === undefined) return [...targets];
  const taken = new Set<UnitId>(targets.map((target) => target.id));
  const candidates = battle.unitsOn(actor.side)
    .filter((unit) => !taken.has(unit.id) && unit.kind !== "system" && unit.condition === "active"
      && unit.isTargetable() && !holds(unit)
      && (ability.targetKind === undefined || unit.kind === ability.targetKind)
      && (ability.excludesSelf !== true || unit.id !== actor.id))
    .sort((left, right) => left.id.localeCompare(right.id));
  return targets.map((target) => {
    if (target.side !== actor.side || !holds(target) || candidates.length === 0) return target;
    const rollBps = readRoll(random, {
      round: battle.round, actionId, sourceId: actor.id, targetId: target.id, checkId: "retarget-status-present",
    });
    const replacement = candidates.splice(Math.floor(rollBps * candidates.length / BASIS_POINTS), 1)[0]!;
    collector.emit({
      type: "TargetRedirected",
      actionId,
      actorId: actor.id,
      requestedTargetId: target.id,
      forcedTargetId: replacement.id,
      reason: "status-present",
    });
    return replacement;
  });
}

/** Lower score goes first; buff ordering uses the panel at action time with statuses included. */
function allyTargetScore(battle: Battle, target: BattleUnit, rule: NonNullable<AbilityDefinition["targetSelection"]>): number {
  const stats = target.effectiveStats();
  const time = timeFor(target, battle.time);
  switch (rule) {
    case "lowest-hp-cap": return target.baseStats.maxHp - target.injury;
    case "lowest-physical-defense": return defenseAt(stats, "physical", time);
    case "lowest-magic-defense": return defenseAt(stats, "magic", time);
    case "lowest-defense": return Math.min(defenseAt(stats, "physical", time), defenseAt(stats, "magic", time));
    case "highest-physical-attack": return -stats.physicalAttack;
    case "highest-magic-attack": return -stats.magicAttack;
    case "highest-attack": return -Math.max(stats.physicalAttack, stats.magicAttack);
    case "highest-speed": return -stats.speed;
    default: return 0;
  }
}

/** Ordinary group spells first set the target count by skill level, then existing rules such as longgong add targets. */
export function groupSpellTargetCount(
  battle: Battle, actor: BattleUnit, ability: AbilityDefinition, available: number, primary?: BattleUnit,
): number {
  const skillLevel = actionSkillLevel(actor, ability);
  const count = ability.targetsBySkillLevel === undefined
    || ability.targetsBySkillLevelVsPveOnly && battle.mode !== "pve"
    || ability.targetsBySkillLevelVsSystemOnly && primary?.kind !== "system"
    ? maximumTargetsFor(actor, ability)
    : ability.targetsBySkillLevel.reduce(
      (best, row) => skillLevel >= row.skillLevel ? Math.max(best, row.targets) : best, 1,
    );
  return Math.min(available, count);
}

/** Extra targets by sect skill level (xiuluo zhuihun, leiling jue against system characters). */
function skillLevelTargetBonus(
  battle: Battle,
  actor: BattleUnit,
  ability: AbilityDefinition,
  primaryTargetId: UnitId | undefined,
): number {
  const table = ability.targetsBySkillLevel;
  if (table === undefined || ability.targetsBySkillLevelVsPveOnly && battle.mode !== "pve") return 0;
  if (ability.targetsBySkillLevelVsSystemOnly) {
    const primary = primaryTargetId === undefined ? undefined : battle.findUnit(primaryTargetId);
    if (primary?.kind !== "system") return 0;
  }
  const skillLevel = actionSkillLevel(actor, ability);
  const targets = table.reduce((best, row) => (skillLevel >= row.skillLevel ? Math.max(best, row.targets) : best), 0);
  return Math.max(0, targets - ability.maximumTargets);
}

export function findExtraTarget(
  battle: Battle,
  source: BattleUnit,
  primaryTarget: BattleUnit,
  ability?: AbilityDefinition,
): BattleUnit | undefined {
  return battle.unitsOn(oppositeSide(source.side))
    .filter(unit => unit.id !== primaryTarget.id && canSelectEnemy(source, unit, ability))
    .sort((left, right) => {
      const speedDifference = right.effectiveStats().speed - left.effectiveStats().speed;
      return speedDifference !== 0 ? speedDifference : left.id.localeCompare(right.id);
    })[0];
}

/** Xuhu holders are completely unselectable for enemies; neither detection nor reveal can see them. */
export function blockedByLingyueVoidGuard(actor: BattleUnit, unit: BattleUnit): boolean {
  return unit.side !== actor.side && unit.hasStatus("lingyueVoidGuard");
}

/** Detection status, advanced detection, or the yingji changkong formation skill: can see invisible and stealthed targets. */
export function seesStealth(unit: BattleUnit): boolean {
  return unit.hasSummonSkill("mhxy-super-perception") || unit.hasStatus("perception") || unit.hasStatus("dragonGaze") || summonSkillTier(unit, "perception") > 0
    || unit.statuses.some(status => status.statusId === "formationSkill" && status.seesStealth === true);
}

/** The skill explicitly declares it can attack invisible targets, or the caster has detection. */
export function canTargetHiddenUnit(unit: BattleUnit, ability?: AbilityDefinition): boolean {
  return ability?.canTargetHidden === true || unit.id.includes("-xiaotian-dog-") || seesStealth(unit)
    || ability !== undefined && starTalentTargetsHidden(unit, ability);
}

export function starTalentTargetsHidden(actor: BattleUnit | UnitState, ability: AbilityDefinition): boolean {
  return ability.id.startsWith("soul_") && evaluateStarTalentMagic({
    actor: actor instanceof BattleUnit ? actor.toState() : actor, abilityId: ability.id, ability, targetIsHidden: true,
  }).ability.canTargetHidden;
}

export function canSelectEnemy(actor: BattleUnit, target: BattleUnit, ability?: AbilityDefinition): boolean {
  return target.side !== actor.side && target.isTargetable() && !target.hasStatus("lingyueVoidGuard")
    && (!isHidden(target) || canTargetHiddenUnit(actor, ability));
}

/** A planned strike may wait for an opposing hero to be revived. Resolution still requires a live target. */
export function matchesPlannedTarget(state: BattleState, actor: UnitState, target: UnitState, ability: AbilityDefinition): boolean {
  if (ability.nativeSkillId === 3104 && target.kind !== "summon" && target.playerControlled === true
    || ability.nativeSkillId === 1202 && (target.kind !== "hero" || !target.playerControlled) && target.kind !== "summon"
    || ability.nativeSkillId === 1201 && target.rage < 50) return false;
  return matchesTargetSelection(state, actor, target, ability);
}

function matchesTargetSelection(state: BattleState, actor: UnitState, target: UnitState, ability: AbilityDefinition): boolean {
  if (ability.excludesSelf && target.id === actor.id
    || ability.targetKind !== undefined && target.kind !== ability.targetKind
    || ability.targetSide === "ally" && target.side !== actor.side
    || ability.targetSide === "enemy" && target.side === actor.side
    || isGhostSeal(ability) && !ghostSealTarget(state.mode, target)) return false;
  return (ability.targetConditions ?? ["active"]).some(condition => condition === target.condition)
    || target.side !== actor.side && target.kind === "hero" && target.condition === "downed" && redirectsHiddenAttack(ability);
}

/** Check order visibility against the same actor skills and statuses used at resolution. */
export function orderTargetMode(state: BattleState, actor: UnitState, target: UnitState, ability: AbilityDefinition,
  mode: "effective" | "selection" = "effective"): "direct" | "formation" | "redirect" | "blocked" {
  const matches = mode === "selection" ? matchesTargetSelection : matchesPlannedTarget;
  if (target.untargetable || target.statuses.some(s => s.statusId === "setImmortalityPhase")
    || !matches(state, actor, target, ability)) return "blocked";
  if (target.side === actor.side) return "direct";
  if (mode === "effective" && target.statuses.some(s => s.statusId === "lingyueVoidGuard"
    || (ability.targetSide === "enemy" && s.statusId === "lingyueProtection"))) return "blocked";
  if (!target.statuses.some(s => s.statusId === "stealthed")
    || canTargetHiddenUnit(createBattleUnit(actor, state.mode), ability)) return "direct";
  // Eagle can grant sight before actions. Keep this choice conditional until the team actually casts.
  if (actor.teamModifiers?.formationId === "eagle" && (state.formationMorale?.[actor.side] ?? 0) >= FORMATION_MORALE_MAX
    && actor.condition === "active" && !actor.statuses.some(s => s.statusId === "formationColdCamp")
    && Object.values(state.units).some(u => u.side === actor.side && u.kind === "hero" && u.condition === "active"
      && (u.id === actor.id || !actor.statuses.some(s => s.statusId === "stealthed") || seesStealth(createBattleUnit(u, state.mode))))) return "formation";
  return redirectsHiddenAttack(ability) ? "redirect" : "blocked";
}

function isFangcunSpellMark(
  status: StatusInstance,
): status is Extract<StatusInstance, { statusId: "spellMarked" }> {
  return status.statusId === "spellMarked"
    && status.sourceSkillId === "sect_qixing_fangcun_curse_script_curse_mark"
    && status.sourceId !== undefined;
}

export function isFangcunSpellMarkFrom(
  status: StatusInstance,
  sourceId: UnitId,
): status is Extract<StatusInstance, { statusId: "spellMarked" }> {
  return isFangcunSpellMark(status) && status.sourceId === sourceId;
}

export function shouldBreakStealth(ability: AbilityDefinition, actor: BattleUnit): boolean {
  if (actor.hasSummonSkill("phantom-entry") || actor.hasSummonSkill("mhxy-super-invisibility") || summonSkillTier(actor, "invisibility") > 0 || actor.hasStatus("concealmentStealth")) return false;
  return !["defend", "protect", "callSummon", "callNascentSpirit", "flee"].includes(ability.id)
    && (ability.id !== "useItem" || ability.targetSide === "enemy")
    && !containsStatusEffect(ability.effect, "stealthed");
}

export function removeStealth(actor: BattleUnit, collector: EventCollector, actionId: string): void {
  const removed = actor.removeStatuses((status) => status.statusId === "stealthed", 1);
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
