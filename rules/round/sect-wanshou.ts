import { getAbility } from "../abilities";
import { Battle } from "../battle";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, StatusInstance } from "../types";
import { applyEffect } from "./effects";
import { applyDamageRecovery } from "./sect-tiance";
import type { EventCollector, RandomSource, StarTalentDamageEvent } from "./shared";
import { emitPhysicalStatusApplied, hasNativeStarTalent, hasStarTalentRoundMarker, starTalentRoll } from "./star-talent-physical";
import { applyStatus, emitStatusRemovals } from "./status";

export function rampageRetainsBeastForm(actor: BattleUnit, ability: AbilityDefinition, round: number): boolean {
  return actor.activeStarBurst(round) === "wanshou_ling/rampage"
    && ability.sectId === "wanshou_ling"
    && (ability.label === "践踏" || ability.label === "疯狂连击");
}

/** Nushou star burst: if not already in shoushen kuangnu this round, gains 1 round of shoushen kuangnu before the frenzy combo resolves. */
export function grantRampageStarBurstBeastRage(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (
    actor.activeStarBurst(battle.round) !== "wanshou_ling/rampage"
    || ability.sectId !== "wanshou_ling"
    || ability.label !== "疯狂连击"
    || actor.hasStatus("beastRage")
  ) {
    return;
  }
  applyStatus(
    battle,
    collector,
    actionId,
    actor.id,
    actor,
    {
      kind: "status",
      statusId: "beastRage",
      remainingRounds: 1,
      // Shares the same WEGO settings as the nushou shoushen kuangnu skill and the star-talent grant; only the duration changes to 1 round.
      damageBonusBps: 0,
      criticalChanceBonusBps: 1_000,
      incomingDamageBonusBps: 1_500,
      sealVulnerabilityBps: 1_000,
    },
    random,
    rules,
    ability,
  );
}

export function clearNonRetainedWanshouBeastForm(
  battle: Battle,
  actor: BattleUnit,
  ability: AbilityDefinition,
  hadBeastFormBeforeAction: boolean,
  actionId: string,
  collector: EventCollector,
): void {
  if (
    !hadBeastFormBeforeAction
    || rampageRetainsBeastForm(actor, ability, battle.round)
    || ability.sectId !== "wanshou_ling"
    || ability.id === "sect_wanshou_ling_cleave_beast_cleave"
    || ability.id === "sect_wanshou_ling_cleave_sky_hunt"
    || ability.id === "sect_wanshou_ling_rampage_sky_hunt"
    || ability.id === "sect_wanshou_ling_rampage_beast_dominion"
    || ability.id === "sect_wanshou_ling_rampage_beast_surge"
    || ability.id === "sect_wanshou_ling_cleave_predator_roar"
    || ability.id === "sect_wanshou_ling_rampage_blood_scent"
    || ability.id === "soul_wanshou_ling_sky-flash"
  ) {
    return;
  }

  const removed = actor.removeStatuses((status) => status.statusId === "beastForm");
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

export function applyWanshouRestSuppression(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  damageEvents: readonly StarTalentDamageEvent[],
  guaranteed: boolean,
  random: RandomSource,
): void {
  if (!actor.hasStatus("beastRage") || !actor.hasStatus("resting") && !actor.hasStatus("fatigued")) return;
  if (damageEvents.some((event) => event.hpAfter === 0)) return;

  const triggered = guaranteed || starTalentRoll(
    battle,
    collector,
    random,
    actionId,
    actor.id,
    actor.id,
    9394,
    "suppress-resting",
    5_000,
  );
  if (!triggered) return;
  emitStatusRemovals(collector, actionId, actor.id, actor.id,
    actor.removeStatuses((status) => status.statusId === "resting" || status.statusId === "fatigued"));
}

export function extendWanshouBeastForm(collector: EventCollector, actionId: string, actor: BattleUnit, rounds: number): void {
  const current = actor.statuses.find(status => status.statusId === "beastForm");
  if (current === undefined) return;
  const extended = { ...current, remainingRounds: current.remainingRounds + rounds };
  actor.applyStatusInstance(extended);
  emitPhysicalStatusApplied(collector, actionId, actor.id, actor, extended);
}

export function extendWanshouBeastFormOnAcquire(
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
): void {
  const acquired = collector.events.some((event) => (
    event.type === "StatusApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.targetId === actor.id
      && event.statusId === "beastForm"
  ));
  if (!acquired) return;
  const current = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "beastForm" }> => (
    status.statusId === "beastForm"
  ));
  if (current === undefined) return;
  extendWanshouBeastForm(collector, actionId, actor, 1);
}

export function extendWanshouBeastFormAtRoundEnd(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  random: RandomSource,
  nativeTalentId: number,
): void {
  if (!actor.isActive()) return;
  const current = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "beastForm" }> => (
    status.statusId === "beastForm" && status.remainingRounds === 1
  ));
  if (current === undefined || !starTalentRoll(
    battle,
    collector,
    random,
    actionId,
    actor.id,
    actor.id,
    nativeTalentId,
    "beast-form-round-end",
    2_500,
  )) return;
  extendWanshouBeastForm(collector, actionId, actor, 2);
}

export function isWanshouFlyStrike(ability: AbilityDefinition): boolean {
  return ability.id === "sect_wanshou_ling_cleave_sky_hunt"
    || ability.id === "sect_wanshou_ling_rampage_sky_hunt";
}

export function extendWanshouBeastRage(
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  rounds: number,
): void {
  const current = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "beastRage" }> => (
    status.statusId === "beastRage"
  ));
  if (current === undefined || rounds <= 0) return;
  const extended = { ...current, remainingRounds: current.remainingRounds + rounds };
  actor.applyStatusInstance(extended);
  emitPhysicalStatusApplied(collector, actionId, actor.id, actor, extended);
}

/** WEGO setting: each target flying strike knocks out adds +20% chance to avoid exhaustion; the native text only says "the more knocked out, the higher the chance". */
const WANSHOU_NO_FATIGUE_BPS_PER_KILL = 2_000;

/** Changkong: flying-strike lifesteal, no exhaustion on knockout, and the possession extension and flying-strike damage window from summoning. */
export function applyWanshouCleaveAfterAction(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[], random: RandomSource,
): void {
  const state = actor.starTalentBattle;
  if (ability.id === "sect_wanshou_ling_cleave_sky_hunt") {
    const lifestealId = [9356, 9304].find(id => hasNativeStarTalent(actor, id));
    if (lifestealId !== undefined && actionDamage.length > 0 && actor.isActive() && state.wanshouLifestealRound !== battle.round
      && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, lifestealId, "lifesteal", 3_000)) {
      state.wanshouLifestealRound = battle.round;
      applyDamageRecovery(collector, actionId, actor, actionDamage, 3_000);
    }
    const kills = new Set(actionDamage.filter(event => event.hpAfter === 0).map(event => event.targetId)).size;
    if (kills > 0 && hasNativeStarTalent(actor, 9316) && actor.hasStatus("fatigued")
      && (state.wanshouNoFatigueCooldownUntilRound ?? 0) < battle.round
      && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, 9316, "no-fatigue",
        Math.min(BASIS_POINTS, kills * WANSHOU_NO_FATIGUE_BPS_PER_KILL))) {
      state.wanshouNoFatigueCooldownUntilRound = battle.round + 5;
      emitStatusRemovals(collector, actionId, actor.id, actor.id, actor.removeStatuses(status => status.statusId === "fatigued"));
    }
  }
  if (ability.id === "callSummon" && collector.events.some(event => event.type === "SummonCreated"
    && event.actionId === actionId && event.sourceId === actor.id)) {
    if (hasNativeStarTalent(actor, 9361) || hasNativeStarTalent(actor, 9313)) state.wanshouSummonedUntilRound = battle.round + 2;
    if (hasNativeStarTalent(actor, 9315) && !actor.hasStatus("fatigued") && !actor.hasStatus("resting")) {
      extendWanshouBeastForm(collector, actionId, actor, 1);
    }
  }
}

/** Nushou: frenzy combo extends kuangnu; when a single-target sect skill does not knock out the target, the unit's own pet follows up with one attack. */
export function applyWanshouRampageAfterAction(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  targets: readonly BattleUnit[], actionDamage: readonly StarTalentDamageEvent[], random: RandomSource, rules: CombatRulesConfig,
): void {
  if (ability.id === "sect_wanshou_ling_rampage_rushdown"
    && (hasNativeStarTalent(actor, 11805) || hasNativeStarTalent(actor, 9307))) {
    extendWanshouBeastRage(collector, actionId, actor, 2);
  }
  const target = targets[0];
  if (!(hasNativeStarTalent(actor, 11812) || hasNativeStarTalent(actor, 9330))
    || ability.sectId !== "wanshou_ling" || ability.soulFormula === true || ability.maximumTargets !== 1
    || actionDamage.length === 0 || target === undefined || !target.isTargetable()) return;
  const basicAttack = getAbility("basicAttack");
  const pet = battle.unitsOn(actor.side).find(unit => unit.kind === "summon" && unit.summonOwnerId === actor.id
    && unit.isActive() && !unit.actionSkipReason(basicAttack, battle.round));
  if (pet) applyEffect(battle, collector, actionId, pet.id, basicAttack.effect!, [target], random, rules, basicAttack);
}

export function applyWanshouSkyHuntLifecycle(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[],
): void {
  // 9372/changkong zidian 1 binds only to the changkong page; nushou's flying strike reuses the same base
  // effects but lacks this node, so the nushou path must not consume changkong's down stacks.
  const isSkyHunt = ability.id === "sect_wanshou_ling_cleave_sky_hunt";

  // The main resolver reads this field before flying-strike damage; the "next time" stacks are consumed after the action.
  if (isSkyHunt && hasNativeStarTalent(actor, 9372)) {
    const state = actor.starTalentBattle;
    state.wanshouSkyHuntDefeatStacks = 0;
  }

  // Changkong zidian 3: after a flying strike knocks out a pet, flying strikes against pets deal 15% more for the next four rounds.
  // The status is written to this battle's snapshot and later damage reads it by round through the physical pure function; the knockout action itself does not benefit.
  if (isSkyHunt && hasNativeStarTalent(actor, 9374)
    && actionDamage.some((event) => {
      if (event.hpAfter !== 0) return false;
      return battle.findUnit(event.targetId)?.toState().kind === "summon";
    })) {
    actor.starTalentBattle.wanshouSkyHuntPetDamageUntilRound = battle.round + 4;
  }
}

// The native text of 9386/11815 and 9388/11817 only gives ratios and does not set rounding for WEGO's status fields;
// this keeps WEGO's integer status parameters and an explicit transform on each status gain.
const WANSHOU_RAGE_POSITIVE_EFFECT_BPS = 9_500;
const WANSHOU_RAGE_NEGATIVE_EFFECT_BPS = 11_000;
const WANSHOU_RAGE_EFFECT_INCREASE_BPS = 12_000;

export function applyWanshouBeastRageLifecycle(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  applyWanshouRageNodeLifecycle(battle, collector, actionId, actor, ability, random, rules);

  // Nushou biyou 2: with only one wanshou ling disciple, a newly gained shoushen kuangnu lasts two extra rounds.
  for (const unit of battle.units) {
    if (!hasNativeStarTalent(unit, 9393) || unit.toState().sectId !== "wanshou_ling") continue;
    const acquired = collector.events.some((event) => (
      event.type === "StatusApplied"
        && event.actionId === actionId
        && event.targetId === unit.id
        && event.statusId === "beastRage"
    ));
    if (!acquired || !unit.hasStatus("beastRage")) continue;
    const wanshouDisciples = battle.unitsOn(unit.side).filter((candidate) => (
      candidate.toState().kind === "hero" && candidate.toState().sectId === "wanshou_ling"
    ));
    if (wanshouDisciples.length === 1) extendWanshouBeastRage(collector, actionId, unit, 2);
  }

  // Nushou zidian 3: the first knockout in kuangnu this round extends it by one round.
  if (hasNativeStarTalent(actor, 9397)
    && actor.toState().sectId === "wanshou_ling"
    && actor.hasStatus("beastRage")
    && actionDamage.some((event) => event.hpAfter === 0)
    && !hasStarTalentRoundMarker(collector, actor.id, "star-talent.9397.beast-rage-kill", battle.round)) {
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      checkId: "star-talent.9397.beast-rage-kill",
      probabilityBps: BASIS_POINTS,
      rollBps: 0,
      success: true,
    });
    extendWanshouBeastRage(collector, actionId, actor, 1);
  }
}

/** Nushou lanyu nodes: consume status rules only on real events of gaining or using shoushen kuangnu. */
function applyWanshouRageNodeLifecycle(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (actor.toState().sectId !== "wanshou_ling" || !actor.isActive()) return;

  const rageTalentId = hasNativeStarTalent(actor, 9386) ? 9386
    : hasNativeStarTalent(actor, 11815) ? 11815 : undefined;
  const rageEffectTalentId = hasNativeStarTalent(actor, 9388) ? 9388
    : hasNativeStarTalent(actor, 11817) ? 11817 : undefined;
  const grantTalentId = hasNativeStarTalent(actor, 9387) ? 9387
    : hasNativeStarTalent(actor, 11816) ? 11816 : undefined;
  const rageAcquired = ability.id === "sect_wanshou_ling_rampage_beast_rage"
    && collector.events.some((event) => (
      event.type === "StatusApplied"
        && event.actionId === actionId
        && event.targetId === actor.id
        && event.statusId === "beastRage"
    ));

  if (rageAcquired) {
    // Lanyu 2 grants shoushen futi only when using shoushen kuangnu while not in beast form; at most three times per battle.
    if (grantTalentId !== undefined && !actor.hasStatus("beastForm")
      && (actor.starTalentBattle.wanshouBeastFormGrantCount ?? 0) < 3) {
      actor.starTalentBattle.wanshouBeastFormGrantCount =
        (actor.starTalentBattle.wanshouBeastFormGrantCount ?? 0) + 1;
      applyStatus(
        battle,
        collector,
        actionId,
        actor.id,
        actor,
        { kind: "status", statusId: "beastForm", remainingRounds: 2 },
        random,
        rules,
        ability,
        `star-talent.${grantTalentId}`,
      );
    }
    applyWanshouRageNodeModifiers(collector, actionId, actor, rageTalentId, rageEffectTalentId);
  }

  // 11823: rolls 25% on summon entry per the native text; if already in kuangnu, extends it by one round instead of rerolling.
  const summonCreated = ability.id === "callSummon" && collector.events.some((event) => (
    event.type === "SummonCreated" && event.actionId === actionId && event.sourceId === actor.id
  ));
  const summonTalentId = hasNativeStarTalent(actor, 11823) ? 11823 : undefined;
  if (summonTalentId === undefined || !summonCreated) return;
  if (actor.hasStatus("beastRage")) {
    extendWanshouBeastRage(collector, actionId, actor, 1);
    return;
  }
  if (!starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, summonTalentId, "summon-beast-rage", 2_500)) {
    return;
  }
  applyWanshouRageStatusFromSummon(
    battle,
    collector,
    actionId,
    actor,
    ability,
    random,
    rules,
    summonTalentId,
  );
  applyWanshouRageNodeModifiers(collector, actionId, actor, rageTalentId, rageEffectTalentId);
}

/** 11823 reuses the existing status parameters of the nushou base skill and does not copy damage segments. */
function applyWanshouRageStatusFromSummon(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  sourceAbility: AbilityDefinition,
  random: RandomSource,
  rules: CombatRulesConfig,
  nativeTalentId: number,
): void {
  applyStatus(
    battle,
    collector,
    actionId,
    actor.id,
    actor,
    {
      kind: "status",
      statusId: "beastRage",
      remainingRounds: 3,
      damageBonusBps: 0,
      criticalChanceBonusBps: 1_000,
      incomingDamageBonusBps: 1_500,
      sealVulnerabilityBps: 1_000,
    },
    random,
    rules,
    sourceAbility,
    `star-talent.${nativeTalentId}`,
  );
  applyStatus(
    battle,
    collector,
    actionId,
    actor.id,
    actor,
    { kind: "status", statusId: "attackUp", remainingRounds: 3, amount: 300, attackScope: "physical" },
    random,
    rules,
    sourceAbility,
    `star-talent.${nativeTalentId}`,
  );
}

function applyWanshouRageNodeModifiers(
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  reductionTalentId: number | undefined,
  increaseTalentId: number | undefined,
): void {
  // Kuangnu gained from another source is added as a fresh normal status next to the special one left by lanyu 1; start from the fresh one.
  const rages = actor.statuses.filter((status): status is Extract<StatusInstance, { statusId: "beastRage" }> => (
    status.statusId === "beastRage"
  ));
  const rage = rages.find((status) => status.special !== true) ?? rages[0];
  if (rage === undefined || (reductionTalentId === undefined && increaseTalentId === undefined)) return;

  const positiveMultiplierBps = (reductionTalentId === undefined ? BASIS_POINTS : WANSHOU_RAGE_POSITIVE_EFFECT_BPS)
    * (increaseTalentId === undefined ? BASIS_POINTS : WANSHOU_RAGE_EFFECT_INCREASE_BPS) / BASIS_POINTS;
  const negativeMultiplierBps = (reductionTalentId === undefined ? BASIS_POINTS : WANSHOU_RAGE_NEGATIVE_EFFECT_BPS)
    * (increaseTalentId === undefined ? BASIS_POINTS : WANSHOU_RAGE_EFFECT_INCREASE_BPS) / BASIS_POINTS;
  const normalizedRage = {
    ...rage,
    ...(reductionTalentId === undefined ? {} : { special: true }),
    damageBonusBps: Math.floor(rage.damageBonusBps * positiveMultiplierBps / BASIS_POINTS),
    criticalChanceBonusBps: Math.floor(rage.criticalChanceBonusBps * positiveMultiplierBps / BASIS_POINTS),
    incomingDamageBonusBps: Math.floor(rage.incomingDamageBonusBps * negativeMultiplierBps / BASIS_POINTS),
    sealVulnerabilityBps: Math.floor(rage.sealVulnerabilityBps * negativeMultiplierBps / BASIS_POINTS),
  };
  // Special and normal statuses are kept apart, so the normal instance has to go before the special one is stored.
  actor.removeStatuses((status) => status.statusId === "beastRage");
  actor.applyStatusInstance(normalizedRage);
  emitPhysicalStatusApplied(collector, actionId, actor.id, actor, normalizedRage);

  const attackUp = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "attackUp" }> => (
    status.statusId === "attackUp" && status.sourceSkillId === rage.sourceSkillId
  ));
  if (attackUp === undefined) return;
  const normalizedAttackUp = {
    ...attackUp,
    // The attack bonus is part of kuangnu, so lanyu 1 makes it undispellable too.
    ...(reductionTalentId === undefined ? {} : { dispellable: false }),
    amount: Math.floor(attackUp.amount * positiveMultiplierBps / BASIS_POINTS),
    ...(attackUp.amountBps === undefined ? {} : {
      amountBps: Math.floor(attackUp.amountBps * positiveMultiplierBps / BASIS_POINTS),
    }),
  };
  actor.applyStatusInstance(normalizedAttackUp);
  emitPhysicalStatusApplied(collector, actionId, actor.id, actor, normalizedAttackUp);
}

export function applyWanshouBreakAirLifecycle(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (actor.toState().sectId !== "wanshou_ling") return;
  const hadBreakAirBeforeAction = actor.hasStatus("breakAir");

  const breakAirTalentId = [9370, 9383].find((nativeTalentId) => hasNativeStarTalent(actor, nativeTalentId));
  const isOnlyWanshouDisciple = battle.unitsOn(actor.side).filter((unit) => (
    unit.toState().kind === "hero"
      && unit.toState().sectId === "wanshou_ling"
  )).length === 1;
  const berserkTriggered = collector.events.some((event) => (
    event.type === "ChanceRolled"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.checkId === "equipment.berserk-strike"
      && event.success
  ));
  const cooldownUntilRound = actor.starTalentBattle.wanshouBreakAirCooldownUntilRound ?? 0;
  if (breakAirTalentId !== undefined
    && isWanshouFlyStrike(ability)
    && actionDamage.length > 0
    && isOnlyWanshouDisciple
    && berserkTriggered
    && cooldownUntilRound < battle.round
    && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id,
      breakAirTalentId, "break-air-berserk", 6_000)) {
    actor.starTalentBattle.wanshouBreakAirCooldownUntilRound = battle.round + 5;
    applyStatus(
      battle,
      collector,
      actionId,
      actor.id,
      actor,
      { kind: "status", statusId: "breakAir", remainingRounds: 2 },
      random,
      rules,
      ability,
      `star-talent.${breakAirTalentId}`,
    );
  }

  const soulBreakAirTalentId = [9371, 9384].find((nativeTalentId) => hasNativeStarTalent(actor, nativeTalentId));
  const isBreakAirSoul = ability.id === "soul_wanshou_ling_sky-flash"
    || ability.id === "soul_wanshou_ling_blood-devour";
  if (soulBreakAirTalentId !== undefined && isBreakAirSoul
    && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id,
      soulBreakAirTalentId, "break-air-soul", 5_000)) {
    applyStatus(
      battle,
      collector,
      actionId,
      actor.id,
      actor,
      { kind: "status", statusId: "breakAir", remainingRounds: 3 },
      random,
      rules,
      ability,
      `star-talent.${soulBreakAirTalentId}`,
    );
  }

  if (!isWanshouFlyStrike(ability) || actionDamage.length === 0
    || !hadBreakAirBeforeAction || !actor.hasStatus("breakAir")) return;
  emitStatusRemovals(collector, actionId, actor.id, actor.id,
    actor.removeStatuses((status) => status.statusId === "breakAir", 1));
}
