import { Battle } from "../battle";
import { isRageAbilityId } from "../rage-abilities";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, AbilityId, BattleEvent, StatusInstance, UnitId } from "../types";
import { applyDamage } from "./damage";
import { applyEffect } from "./effects";
import { type EventCollector, type RandomSource, type StarTalentDamageEvent, oppositeSide, readRoll } from "./shared";
import { hasNativeStarTalent, starTalentRoll } from "./star-talent-physical";
import { applyStatus } from "./status";
import { canSelectEnemy } from "./targets";

export function applyTianmoStealthDamageReduction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const enteredStealth = collector.events.some((event) => (
    event.type === "StatusApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.targetId === actor.id
      && event.statusId === "stealthed"
  ));
  if (!enteredStealth || !actor.isActive()) return;

  // Reuse the existing damageReduction status instead of adding a cross-round field. No damageKind is set, so it covers
  // both physical and magic damage, matching the native text "damage taken this round".
  applyStatus(
    battle,
    collector,
    actionId,
    actor.id,
    actor,
    { kind: "status", statusId: "damageReduction", remainingRounds: 1, amountBps: 1_000 },
    random,
    rules,
    ability,
  );
}

/** The native text for tianmo plant poison only says it "reduces some HP each round" (unconfirmed); WEGO setting: reuse the V1 value of the existing poison heart skill. */
const TIANMO_PLANT_POISON_DAMAGE = 300;
const TIANMO_PLANT_POISON_ROUNDS = 3;
/** The replacement text for cold-cherry-snow explicitly gives 4 rounds; the poison amount still uses the WEGO setting above. */
const TIANMO_COLD_CHERRY_PLANT_POISON_ROUNDS = 4;

const TIANMO_NIGHT_SHADOW_SKILL_IDS: ReadonlySet<AbilityId> = new Set([
  "sect_tianmo_li_shadow_strike_shadow_backstab",
  "sect_tianmo_li_shadow_strike_shadow_fan",
  "sect_tianmo_li_swift_seal_dark_cut",
]);
/** The native text only gives the chances of the three skills, not the nightShadow duration; WEGO setting: three rounds. */
const TIANMO_NIGHT_SHADOW_ROUNDS = 3;

export function applyTianmoPlantPoisonLifecycle(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[],
  random: RandomSource,
  rules: CombatRulesConfig,
  hasTalent: (nativeTalentId: number) => boolean,
): void {
  const starPowerTalentId = hasTalent(1435) ? 1435 : hasTalent(1436) ? 1436 : undefined;
  const physicalAction = ability.tags.includes("physical") || actionDamage.length > 0;
  const actionHits = collector.events.filter((event): event is StarTalentDamageEvent => (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.amount > 0
      && event.targetId !== actor.id
      && battle.findUnit(event.targetId)?.side !== actor.side
      && (event.damageKind === "physical" || physicalAction && event.damageKind === "direct" || event.damageKind === "magic")
  ));
  const hitTargets = new Map<UnitId, BattleUnit>();
  for (const event of actionHits) {
    const target = battle.findUnit(event.targetId);
    if (target !== undefined && target.isActive()) hitTargets.set(target.id, target);
  }
  // Only actual hit events can apply plant poison, so an action fully dodged or blocked by a shield cannot poison.
  if (hitTargets.size === 0) return;

  const actionAlreadyAppliedPoison = (target: BattleUnit): boolean => collector.events.some((event) => (
    event.type === "StatusApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.targetId === target.id
      && event.statusId === "poison"
  ));
  const applyPlantPoison = (
    target: BattleUnit,
    nativeTalentId: number,
    remainingRounds: number,
  ): void => {
    if (!target.isActive()) return;
    applyStatus(
      battle,
      collector,
      actionId,
      actor.id,
      target,
      {
        kind: "status",
        statusId: "poison",
        remainingRounds,
        // WEGO setting: the native plant poison text only says "reduces some HP each round"; reuse poison heart's 300.
        amount: TIANMO_PLANT_POISON_DAMAGE,
      },
      random,
      rules,
      ability,
      `star-talent.${nativeTalentId}`,
    );
  };

  // Star power: a physical attack at night, in stealth or under nightShadow has a 30% chance to apply plant poison;
  // biyou 3 raises the same trigger to 100% instead of adding a second random roll.
  const stealthWasActive = (actor.entryTime ?? battle.time).isNight
    || actor.hasStatus("stealthed")
    // nightShadow gained during this action does not count; nightShadow consumed by this action still does.
    || actor.hasStatus("nightShadow") && !collector.events.some(event => event.type === "StatusApplied"
      && event.actionId === actionId && event.targetId === actor.id && event.statusId === "nightShadow")
    || collector.events.some((event) => (
      event.type === "StatusRemoved"
        && event.actionId === actionId
        && event.sourceId === actor.id
        && event.targetId === actor.id
        && (event.statusId === "stealthed" || event.statusId === "nightShadow")
    ));
  if (starPowerTalentId !== undefined && physicalAction && stealthWasActive) {
    const guaranteedTalentId = hasTalent(8899) ? 8899 : hasTalent(11312) ? 11312 : undefined;
    const chance = guaranteedTalentId !== undefined ? BASIS_POINTS : hasTalent(8826) ? 6_000 : 3_000;
    for (const target of hitTargets.values()) {
      if (actionAlreadyAppliedPoison(target)) continue;
      if (starTalentRoll(
        battle,
        collector,
        random,
        actionId,
        actor.id,
        target.id,
        guaranteedTalentId ?? starPowerTalentId,
        "plant-poison",
        chance,
      )) {
        applyPlantPoison(target, guaranteedTalentId ?? starPowerTalentId, TIANMO_PLANT_POISON_ROUNDS);
      }
    }
  }

  // biyou 2: cold-cherry-snow's frost is replaced by 4 rounds of plant poison. First remove the slow this skill applied,
  // then apply the replacement. The poison amount uses the WEGO setting above.
  if (hasTalent(11311) && ability.id === "soul_tianmo_li_cold-cherry-snow") {
    for (const target of hitTargets.values()) {
      const removed = target.removeStatuses((status) => (
        status.statusId === "speedDown"
          && status.sourceId === actor.id
          && status.sourceSkillId === ability.id
      ));
      for (const status of removed) {
        collector.emit({
          type: "StatusRemoved",
          actionId,
          sourceId: actor.id,
          targetId: target.id,
          statusId: status.statusId,
          sourceSkillId: status.sourceSkillId,
        });
      }
      applyPlantPoison(target, 11311, TIANMO_COLD_CHERRY_PLANT_POISON_ROUNDS);
    }
  }
}

/**
 * Anxi Biyou I: using a rage skill (stable rage_* ids, never Chinese names) grants 3 rounds of [anxi]:
 * attacks ignore 3% defense, plus 3% per carried armor-penetration equipment effect.
 */
export function applyTianmoShadowAssault(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  random: RandomSource, rules: CombatRulesConfig, hasTalent: (nativeTalentId: number) => boolean,
): void {
  const nativeTalentId = [8897, 11310].find(hasTalent);
  if (nativeTalentId === undefined || !actor.isActive()
    || !(ability.tags.includes("rage") || isRageAbilityId(ability.id))) return;
  const state = actor.toState();
  const armorPenetrationCount = (state.kind === "hero" ? state.equipmentPassiveIds ?? [] : [])
    .filter(id => id === "armor_penetration").length;
  applyStatus(battle, collector, actionId, actor.id, actor,
    { kind: "status", statusId: "shadowAssault", remainingRounds: 3, amountBps: 300 + armorPenetrationCount * 300 },
    random, rules, ability, `star-talent.${nativeTalentId}`);
}

/** Shadow-assault knockout nodes: stealth, damage bonus after a plant-poison knockout, and battle-long marks. */
export function applyTianmoDefeatRewards(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[], random: RandomSource, rules: CombatRulesConfig,
): void {
  const defeated = actionDamage.filter(event => event.hpAfter === 0).map(event => battle.getUnit(event.targetId));
  if (defeated.length === 0) return;
  if (hasNativeStarTalent(actor, 8830) && defeated.some(unit => unit.statuses.some(status =>
    status.statusId === "poison" && status.poisonKind === "plant"))) {
    actor.starTalentBattle.tianmoPoisonKillUntilRound = battle.round + 3;
  }
  if (hasNativeStarTalent(actor, 8832) && (ability.id === "sect_tianmo_li_shadow_strike_night_blade"
    || ability.id === "sect_tianmo_li_shadow_strike_shadow_backstab")) {
    actor.starTalentBattle.tianmoMarkedTargetIds = [...new Set([
      ...actor.starTalentBattle.tianmoMarkedTargetIds ?? [], ...defeated.map(unit => unit.id),
    ])];
  }
  if (hasNativeStarTalent(actor, 8820) && actor.isActive()
    && starTalentRoll(battle, collector, random, actionId, actor.id, defeated[0].id, 8820, "defeat-stealth", 3_500)) {
    applyStatus(battle, collector, actionId, actor.id, actor,
      { kind: "status", statusId: "stealthed", remainingRounds: 1 }, random, rules, ability, "star-talent.8820");
  }
}

export function applyTianmoNightShadowLifecycle(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[],
  random: RandomSource,
  rules: CombatRulesConfig,
  hasNativeTalent: (nativeTalentId: number) => boolean,
): void {
  // After any of the three native skills resolves, first remove one old nightShadow; stealth itself is still handled by the existing reveal logic.
  // Anxi Hejing: Gangqie used under nightShadow also consumes it.
  if (TIANMO_NIGHT_SHADOW_SKILL_IDS.has(ability.id)
    || ability.id === "sect_tianmo_li_shadow_strike_silent_kill" && hasNativeTalent(8833)) {
    const removed = actor.removeStatuses((status) => status.statusId === "nightShadow", 1);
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

  if (!actor.isActive()) return;

  let duration = 0;
  if (ability.id === "sect_tianmo_li_shadow_strike_shadow_backstab" && hasNativeTalent(8887)) {
    duration = 2;
    // chixiao 1: if a backstab under nightShadow knocks out its target, backstab another target once more.
    const usedNightShadow = collector.events.some(event => event.type === "StatusRemoved"
      && event.actionId === actionId && event.targetId === actor.id && event.statusId === "nightShadow");
    const defeated = actionDamage.find(event => event.hpAfter === 0);
    const candidates = battle.unitsOn(oppositeSide(actor.side))
      .filter(unit => unit.id !== defeated?.targetId && canSelectEnemy(actor, unit, ability));
    if (usedNightShadow && defeated !== undefined && candidates.length > 0) {
      const roll = readRoll(random, { round: battle.round, actionId, sourceId: actor.id, targetId: defeated.targetId, checkId: "sect-follow-up-target" });
      const next = candidates[Math.min(candidates.length - 1, Math.floor(roll * candidates.length / BASIS_POINTS))];
      applyEffect(battle, collector, actionId, actor.id, ability.effect!, [next], random, rules, ability);
      if (!actor.isActive()) return;
    }
  }
  // The native descriptions of backstab, shadow fan and dark cut give 40%, 30% and 50%. Use the regular sect status roll
  // event here so that characters without star talents also gain nightShadow after a real action.
  const baseChanceBps = ability.id === "sect_tianmo_li_shadow_strike_shadow_backstab"
    ? 4_000
    : ability.id === "sect_tianmo_li_shadow_strike_shadow_fan"
      ? 3_000
      : ability.id === "sect_tianmo_li_swift_seal_dark_cut"
        ? 5_000
        : undefined;
  if (baseChanceBps !== undefined) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      checkId: "sect-status",
    });
    const success = rollBps < baseChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      checkId: "sect-status",
      probabilityBps: baseChanceBps,
      rollBps,
      success,
    });
    if (success) duration = Math.max(duration, TIANMO_NIGHT_SHADOW_ROUNDS);
  }

  const leftStealth = collector.events.some((event) => (
    event.type === "StatusRemoved"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.targetId === actor.id
      && event.statusId === "stealthed"
  ));
  const defeatedTarget = actionDamage.find((event) => event.hpAfter === 0)?.targetId;

  for (const nativeTalentId of [8892, 11305]) {
    if (!hasNativeTalent(nativeTalentId) || !leftStealth) continue;
    if (starTalentRoll(
      battle,
      collector,
      random,
      actionId,
      actor.id,
      actor.id,
      nativeTalentId,
      "night-shadow-enter",
      3_000,
    )) {
      duration = Math.max(duration, 3);
    }
  }

  for (const nativeTalentId of [8893, 11306]) {
    if (!hasNativeTalent(nativeTalentId) || defeatedTarget === undefined) continue;
    if (starTalentRoll(
      battle,
      collector,
      random,
      actionId,
      actor.id,
      defeatedTarget,
      nativeTalentId,
      "night-shadow-defeat",
      3_500,
    )) {
      duration = Math.max(duration, 2);
    }
  }

  if (duration <= 0) return;
  applyStatus(
    battle,
    collector,
    actionId,
    actor.id,
    actor,
    { kind: "status", statusId: "nightShadow", remainingRounds: duration },
    random,
    rules,
    ability,
  );
}

export function applyTianmoLowHpExecute(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  damageEvents: readonly StarTalentDamageEvent[],
  random: RandomSource,
  rules: CombatRulesConfig,
  nativeTalentId: number,
): void {
  if (!actor.isActive()) return;

  for (const damage of damageEvents) {
    const target = battle.findUnit(damage.targetId);
    if (target === undefined || !target.isActive() || damage.hpAfter <= 0) continue;
    if (target.baseStats.maxHp <= 0 || damage.hpAfter * BASIS_POINTS >= target.baseStats.maxHp * 500) continue;

    const plantPoison = target.statuses.some((status) => (
      status.statusId === "poison" && status.poisonKind === "plant"
    ));
    if (!plantPoison && !starTalentRoll(
      battle,
      collector,
      random,
      actionId,
      actor.id,
      target.id,
      nativeTalentId,
      "execute-low-hp",
      5_000,
    )) continue;

    // hpAfter is the target's HP after that hit; the shared resolver caps direct damage at the current remaining HP.
    applyDamage(
      battle,
      collector,
      {
        actionId,
        sourceId: actor.id,
        targetId: target.id,
        damageKind: "direct",
        basePower: Math.max(1, damage.hpAfter),
        abilityId: ability.id,
        targetCount: 1,
        isPrimaryTarget: false,
      },
      random,
      rules,
    );
  }
}

export function applyTianmoColdCherrySlowBonus(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
): void {
  const statusEvents = collector.events.filter((event): event is Extract<BattleEvent, { type: "StatusApplied" }> => (
    event.type === "StatusApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.statusId === "speedDown"
  ));
  for (const event of statusEvents) {
    const target = battle.findUnit(event.targetId);
    const current = target?.statuses.find((status): status is Extract<StatusInstance, { statusId: "speedDown" }> => (
      status.statusId === "speedDown" && status.sourceId === actor.id
    ));
    if (target === undefined || current === undefined) continue;

    // The status stores flat speed points; the node's ten percentage points become ten percent of the target's base speed.
    const increasedAmount = current.amount + Math.floor(target.baseStats.speed * 0.1);
    if (increasedAmount <= current.amount) continue;
    const enhanced = { ...current, amount: increasedAmount };
    target.applyStatusInstance(enhanced);
    collector.emit({
      type: "StatusApplied",
      actionId,
      sourceId: actor.id,
      targetId: target.id,
      statusId: enhanced.statusId,
      sourceSkillId: enhanced.sourceSkillId,
      remainingRounds: enhanced.remainingRounds,
      amount: enhanced.amount,
    });
  }
}
