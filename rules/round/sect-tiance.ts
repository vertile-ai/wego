import { targetIsNonPlayer } from "../star-talents";
import { getAbility } from "../abilities";
import { Battle } from "../battle";
import { BASIS_POINTS, strikeScale, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, AbilityId, StatusInstance, UnitId } from "../types";
import { applyDamage } from "./damage";
import { applyEffect } from "./effects";
import { applyResolvedHeal, healingReceivedBpsOf, withHealingReceived } from "./healing";
import { TIANCE_BURST_SKILLS } from "../star-talent-physical";
import { type EventCollector, type PendingAction, type RandomSource, type StarTalentDamageEvent, oppositeSide, readRoll } from "./shared";
import { hasNativeStarTalent, starTalentRoll } from "./star-talent-physical";
import { applyStatus, emitStatusRemovals } from "./status";
import { canSelectEnemy } from "./targets";

export function applyTianceGuardedRushCharge(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  actor: BattleUnit,
  target: BattleUnit,
  random: RandomSource,
  rules: CombatRulesConfig,
  ability: AbilityDefinition,
): void {
  if (!actor.isActive() || !target.isTargetable()) {
    return;
  }

  // The native text states that the charge round rests, raises physical defense and spiritual power, and costs 5% of max HP;
  // the auto-attack round keeps only the attack resolution and does not deduct this cost again from the skill effect.
  applyEffect(
    battle,
    collector,
    actionId,
    sourceId,
    {
      kind: "sequence",
      effects: [
        { kind: "status", statusId: "resting", remainingRounds: 1, applyTo: "source" },
        // The native text gives no absolute size for the physical defense / spiritual power gain; 300 is a WEGO setting.
        { kind: "status", statusId: "defenseUp", remainingRounds: 2, amount: 300, defenseScope: "physical", applyTo: "source" },
        { kind: "status", statusId: "attackUp", remainingRounds: 2, amount: 300, attackScope: "magic", applyTo: "source" },
        { kind: "selfDamage", hpBps: 500, basis: "maximum" },
      ],
    },
    [actor],
    random,
    rules,
    ability,
  );

  applyStatus(
    battle,
    collector,
    actionId,
    sourceId,
    actor,
    {
      kind: "status",
      statusId: "guardedRushCharge",
      remainingRounds: 2,
      targetId: target.id,
    },
    random,
    rules,
    ability,
  );
}

export function consumeTianceGuardedRushCharge(
  actor: BattleUnit,
  collector: EventCollector,
  actionId: string,
): void {
  const removed = actor.removeStatuses((status) => status.statusId === "guardedRushCharge", 1);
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

export function queueTianceGuardedRushCharges(
  battle: Battle,
  pending: PendingAction[],
  indexBase: number,
): void {
  let chargeIndex = 0;
  for (const actor of battle.units) {
    const charge = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "guardedRushCharge" }> => (
      status.statusId === "guardedRushCharge"
    ));
    if (charge === undefined) continue;
    // The advertised boss phase takes precedence over an automatic charge.
    if (pending.some(entry => entry.order.actorId === actor.id && getAbility(entry.order.abilityId).effect?.kind === "starBossSkill")) continue;

    const ability = getAbility((charge.sourceSkillId ?? "sect_tiance_breakthrough_guard_rush") as AbilityId);
    // The charged auto-action replaces the manual action submitted this round, but does not use forcedNext,
    // so the skill's own 180% speed rate takes part in normal ordering.
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      if (pending[index].order.actorId === actor.id) pending.splice(index, 1);
    }
    pending.push({
      order: { actorId: actor.id, abilityId: ability.id, targetIds: [charge.targetId] },
      index: indexBase + chargeIndex,
      isTianceGuardedRushAuto: true,
    });
    chargeIndex += 1;
  }
}

/** Pojun Purple III: when Hengsao Tianxia knocks out a pet, 50% chance of one extra normal attack on another pet. */
export function applyTianceSweepPetFollowUp(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[], random: RandomSource, rules: CombatRulesConfig,
): void {
  const talentId = [8550, 8512].find(id => hasNativeStarTalent(actor, id));
  if (talentId === undefined || ability.id !== "sect_tiance_breakthrough_war_march" || !actor.isActive()) return;
  const defeated = actionDamage.find(event => event.hpAfter === 0 && battle.findUnit(event.targetId)?.kind === "summon");
  if (defeated === undefined) return;
  const basicAttack = getAbility("basicAttack");
  const hit = new Set(actionDamage.map(event => event.targetId));
  const pets = battle.unitsOn(oppositeSide(actor.side))
    .filter(unit => unit.kind === "summon" && !hit.has(unit.id) && canSelectEnemy(actor, unit, basicAttack));
  if (pets.length === 0
    || !starTalentRoll(battle, collector, random, actionId, actor.id, defeated.targetId, talentId, "pet-follow-up", 5_000)) return;
  const roll = readRoll(random, { round: battle.round, actionId, sourceId: actor.id, targetId: defeated.targetId, checkId: "sect-follow-up-target" });
  const pet = pets[Math.min(pets.length - 1, Math.floor(roll * pets.length / BASIS_POINTS))];
  applyEffect(battle, collector, actionId, actor.id, basicAttack.effect!, [pet], random, rules, basicAttack);
}

/** Pojun Brown: Hengsao Tianxia, Yigu Zuoqi and Shibu Kedang cost an extra 3% of the user's max HP. */
export function applyTianceExtraHpCost(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  random: RandomSource, rules: CombatRulesConfig,
): void {
  if (!TIANCE_BURST_SKILLS.has(ability.id) || !hasNativeStarTalent(actor, 8530)) return;
  applyEffect(battle, collector, actionId, actor.id, { kind: "selfDamage", hpBps: 300, basis: "maximum" }, [actor], random, rules, ability);
}

/** Cangfeng Brown: Hengsao Tianxia has a 15% chance to skip exhaustion; doubled after a knockout, and each knockout raises the base chance by 3%, up to 30%. */
export function applyTianceHiddenEdgeFatigueAvoidance(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[], random: RandomSource,
): void {
  if (ability.id !== "sect_tiance_hidden_edge_war_march" || !hasNativeStarTalent(actor, 8531)) return;
  const kills = actor.starTalentBattle.tianceWarMarchKills ?? 0;
  const killed = actionDamage.some(event => event.hpAfter === 0);
  if (killed) actor.starTalentBattle.tianceWarMarchKills = kills + 1;
  if (!actor.hasStatus("fatigued")) return;
  const chance = Math.min(3_000, 1_500 + kills * 300) * (killed ? 2 : 1);
  if (!starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, 8531, "no-fatigue", chance)) return;
  emitStatusRemovals(collector, actionId, actor.id, actor.id, actor.removeStatuses(status => status.statusId === "fatigued"));
}

/** Cangfeng Blue II: when Hengsao Tianxia knocks out a non-character target, the first such exhaustion in the battle is waived. */
export function applyTianceHiddenEdgeWarMarchFatiguePrevention(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[],
): void {
  if (!(hasNativeStarTalent(actor, 8595) || hasNativeStarTalent(actor, 11008))
    || ability.id !== "sect_tiance_hidden_edge_war_march"
    || actor.starTalentBattle.tianceWarMarchFatiguePrevented === true) {
    return;
  }
  const defeatedNonPlayer = actionDamage.some((event) => (
    event.hpAfter === 0 && targetIsNonPlayer(battle.findUnit(event.targetId)?.toState(), battle.mode === "pve")
  ));
  if (!defeatedNonPlayer) return;
  const fatigueApplied = collector.events.some((event) => (
    event.type === "StatusApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.targetId === actor.id
      && event.statusId === "fatigued"
  ));
  if (!fatigueApplied || !actor.hasStatus("fatigued")) return;
  const removed = actor.removeStatuses((status) => status.statusId === "fatigued", 1);
  if (removed.length === 0) return;
  actor.starTalentBattle.tianceWarMarchFatiguePrevented = true;
  emitStatusRemovals(collector, actionId, actor.id, actor.id, removed);
}

/** Restores HP based on the total damage of this action. */
export function applyDamageRecovery(
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  damageEvents: readonly StarTalentDamageEvent[],
  recoveryBps: number,
): void {
  const amount = damageEvents.reduce((total, damage) => total + Math.max(0, damage.amount), 0);
  if (amount <= 0 || !actor.isActive()) return;
  // Healing from damage counts as life steal and uses the user's own healing-received modifier.
  const healingReceivedBps = healingReceivedBpsOf(actor);
  applyResolvedHeal(collector, actionId, actor.id, actor,
    withHealingReceived(Math.floor(amount * recoveryBps / BASIS_POINTS), healingReceivedBps), 0, undefined, undefined, healingReceivedBps);
}

export function applyTianceHiddenEdgeFollowUp(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const primary = targets[0];
  if (!actor.isActive() || primary === undefined || primary.isActive()) return;
  if (ability.effect?.kind !== "sequence") return;
  const multiDamage = ability.effect.effects.find((effect): effect is Extract<AbilityEffect, { kind: "multiDamage" }> => (
    effect.kind === "multiDamage" && effect.damageKind === "physical"
  ));
  if (multiDamage === undefined) return;

  const primaryHits = new Set(
    collector.events
      .filter((event): event is StarTalentDamageEvent => (
        event.type === "DamageApplied"
          && event.actionId === actionId
          && event.sourceId === actor.id
          && event.targetId === primary.id
          && event.damageKind === "physical"
          && event.trigger === undefined
          && event.hitIndex !== undefined
      ))
      .map((event) => event.hitIndex as number),
  );
  if (primaryHits.size === 0 || ![...primaryHits].some((hitIndex) => (
    collector.events.some((event): event is StarTalentDamageEvent => (
      event.type === "DamageApplied"
        && event.actionId === actionId
        && event.sourceId === actor.id
        && event.targetId === primary.id
        && event.damageKind === "physical"
        && event.hpAfter === 0
        && event.hitIndex === hitIndex
    ))
  ))) return;

  const nextHitIndex = Math.max(...primaryHits) + 1;
  const remainingHits = Math.max(0, multiDamage.hits - nextHitIndex);
  if (remainingHits === 0) return;
  const candidates = battle.unitsOn(actor.side === "ours" ? "enemy" : "ours")
    .filter((unit) => unit.id !== primary.id && canSelectEnemy(actor, unit, ability));
  if (candidates.length === 0) return;
  const targetRoll = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId: actor.id,
    targetId: primary.id,
    checkId: "sect-follow-up-target",
  });
  const followUpTarget = candidates[Math.min(candidates.length - 1,
    Math.floor(targetRoll * candidates.length / BASIS_POINTS))];
  if (followUpTarget === undefined) return;
  collector.emit({
    type: "TargetRedirected",
    actionId,
    actorId: actor.id,
    requestedTargetId: primary.id,
    forcedTargetId: followUpTarget.id,
    reason: "target-defeated",
  });

  const hitMultiplierBps = multiDamage.hitMultiplierBps ?? BASIS_POINTS;
  const basePower = Math.max(1, Math.floor(multiDamage.basePower * hitMultiplierBps / BASIS_POINTS));
  for (let offset = 0; offset < remainingHits; offset += 1) {
    if (!actor.isActive() || !followUpTarget.isTargetable()) break;
    applyDamage(battle, collector, {
      actionId,
      sourceId: actor.id,
      targetId: followUpTarget.id,
      damageKind: "physical",
      basePower: multiDamage.strikeProfile ? multiDamage.basePower : basePower,
      strike: strikeScale(multiDamage, nextHitIndex + offset),
      abilityId: ability.id,
      targetCount: 1,
      isPrimaryTarget: false,
      defenseIgnoreBps: multiDamage.defenseIgnoreBps,
      damageTags: multiDamage.damageTags,
      injuryBps: multiDamage.injuryBps,
      hitIndex: nextHitIndex + offset,
    }, random, rules);
  }
}

/** The four-round ambush window follows the attack status granted by the same skill. */
export function hasTianceAmbush(unit: BattleUnit): boolean {
  return unit.statuses.some(status => status.statusId === "attackUp" && (
    status.sourceSkillId === "sect_tiance_breakthrough_linebreaker"
      || status.sourceSkillId === "sect_tiance_hidden_edge_pursuit"
  ));
}
