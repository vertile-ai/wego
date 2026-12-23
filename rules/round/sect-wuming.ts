import { WUMING_CLOUD_TRIPLE } from "../star-talent-physical";
import { starTalentEffectId } from "../star-talents";
import { canSelectEnemy } from "./targets";
import { Battle } from "../battle";
import { statusIsDispellable, statusIsPositive } from "../status-classes";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, BattleEvent, StatusInstance, UnitId } from "../types";
import { applyDamage } from "./damage";
import { applyCleanse, applyResolvedHeal, healingReceivedBpsOf, withHealingReceived } from "./healing";
import { type EventCollector, type RandomSource, type StarTalentDamageEvent, WUMING_DEFEAT_EVENT_TYPES, WUMING_WIND_GUARD_HAOMING_SKILL_ID, oppositeSide, readRoll } from "./shared";
import { emitPhysicalStatusApplied, hasNativeStarTalent, starTalentRoll, starTalentActionDamageEvents } from "./star-talent-physical";
import { hasSealNativeStarTalent } from "./star-talent-seal";
import { applyStatus, emitStatusRemovals } from "./status";

/** Extra chance for Nuoyi Ren's other attribute-type buffs. */
const WUMING_RELOCATION_EXTRA_CHANCE_BPS = 4_000;

/**
 * Native post-action handling for wuming_gu base skills. The skill declaration can only express the main effect; extra
 * attacks and "chance to gain Mie Hun after a knockout" must be checked after this action's real damage events, so a target
 * is not assumed knocked out and the effect does not misfire.
 */
export function applyWumingNativeAfterAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const isWumingHarvest = ability.id === "sect_wuming_gu_wind_guard_harvest"
    || ability.id === "sect_wuming_gu_soul_harvest_harvest";
  const isWumingMoonStrike = ability.id === "sect_wuming_gu_soul_harvest_moon_strike";
  if (!isWumingHarvest && !isWumingMoonStrike) return;

  const actionDefeatedTargetIds = (): Set<UnitId> => {
    const defeated = new Set<UnitId>();
    for (const event of collector.events) {
      if (!WUMING_DEFEAT_EVENT_TYPES.has(event.type) || !("causeEventId" in event)) continue;
      const cause = collector.events.find(candidate => candidate.eventId === event.causeEventId);
      if (cause?.type !== "DamageApplied"
        || cause.actionId !== actionId
        || cause.sourceId !== actor.id) continue;
      defeated.add(event.targetId);
    }
    return defeated;
  };

  if (isWumingHarvest) {
    const defeated = actionDefeatedTargetIds().size > 0;
    // The native text of 1602 states 20% normally and 40% after a knockout; only an actual knockout counts for the latter.
    const probabilityBps = defeated ? 4_000 : 2_000;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      checkId: "sect-status",
    });
    const success = rollBps < probabilityBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      checkId: "sect-status",
      probabilityBps,
      rollBps,
      success,
    });
    if (success) {
      applyStatus(battle, collector, actionId, actor.id, actor, {
        kind: "status",
        statusId: "soulErasure",
        remainingRounds: 2,
      }, random, rules, ability);
    }
  }

  if (!isWumingMoonStrike) return;
  const primary = targets.find(target => target.side !== actor.side);
  if (primary === undefined) return;
  const candidates = battle.unitsOn(oppositeSide(actor.side))
    .filter(target => target.id !== primary.id && canSelectEnemy(actor, target, ability))
    .sort((left, right) => left.id.localeCompare(right.id));
  if (candidates.length === 0) return;
  const rollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId: actor.id,
    targetId: primary.id,
    checkId: "sect-follow-up-target",
    hitIndex: 1,
  });
  const target = candidates[Math.min(
    candidates.length - 1,
    Math.floor(rollBps * candidates.length / BASIS_POINTS),
  )]!;
  // The native text of Qianren has only one "randomly attack the next target again"; the extra hit carries no follow-up field,
  // so the generic knockout follow-up cannot recurse on it.
  applyDamage(battle, collector, {
    actionId,
    sourceId: actor.id,
    targetId: target.id,
    damageKind: "physical",
    basePower: 360,
    targetCount: 1,
    abilityId: ability.id,
    hitIndex: 1,
  }, random, rules);
}

export function transferWumingAttributeStatuses(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  source: BattleUnit,
  target: BattleUnit,
  random: RandomSource,
): void {
  const attributeStatuses = target.statuses.filter((status) => statusIsDispellable(status) && (
    status.statusId === "attackUp"
      || status.statusId === "defenseUp"
      || status.statusId === "speedUp"
      || status.statusId === "dodgeBoost"
  ));
  if (attributeStatuses.length === 0) return;

  const selectedRollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId: source.id,
    targetId: target.id,
    checkId: "sect-target-count",
  });
  const selected = attributeStatuses[Math.min(
    attributeStatuses.length - 1,
    Math.floor(selectedRollBps * attributeStatuses.length / BASIS_POINTS),
  )];
  if (selected === undefined) return;

  const transferred = [selected];
  for (const status of attributeStatuses) {
    if (status === selected) continue;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: source.id,
      targetId: target.id,
      checkId: "sect-secondary-status",
    });
    const success = rollBps < WUMING_RELOCATION_EXTRA_CHANCE_BPS;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: source.id,
      targetId: target.id,
      checkId: "sect-secondary-status",
      probabilityBps: WUMING_RELOCATION_EXTRA_CHANCE_BPS,
      rollBps,
      success,
    });
    if (success) transferred.push(status);
  }

  for (const status of transferred) {
    if (status === selected) {
      const removed = target.removeStatusInstance(status);
      // While buffs are blocked the buff is still taken, but the taker does not get it, consistent with other buff-stealing rules.
      if (source.hasStatus("buffBlocked")) emitStatusRemovals(collector, actionId, source.id, target.id, removed);
    }
    if (source.hasStatus("buffBlocked") && statusIsPositive(status)) {
      collector.emit({ type: "StatusBlocked", actionId, sourceId: target.id, targetId: source.id,
        statusId: status.statusId, reason: "buff-blocked" });
      continue;
    }
    const existing = source.statuses.find((candidate) => candidate.statusId === status.statusId && statusIsDispellable(candidate));
    const applied = existing === undefined
      ? status
      : { ...existing, remainingRounds: existing.remainingRounds + 2 };
    source.applyStatusInstance(applied);
    collector.emit({
      type: "StatusTransferred",
      actionId,
      sourceId: source.id,
      targetId: target.id,
      transferredTargetId: source.id,
      statusId: status.statusId,
      sourceSkillId: status.sourceSkillId,
      statusSourceId: status.sourceId,
      remainingRounds: applied.remainingRounds,
    });
  }
}

/** wuming_gu Huiming: the no-revive status applied by Qianren Xihun or the wind_guard Star Burst; it also disables Baoming, Buqu and Shenyou. */
export function isWumingHaoming(status: StatusInstance): boolean {
  return status.statusId === "reviveBlocked"
    && (status.sourceSkillId?.endsWith("_moon_strike") === true
      || status.sourceSkillId === WUMING_WIND_GUARD_HAOMING_SKILL_ID);
}

export function applyWumingStarForceRecovery(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  damageEvents: readonly StarTalentDamageEvent[],
  nativeTalentId: number,
  random: RandomSource,
  sourceAbility?: AbilityDefinition,
): void {
  if (!actor.isActive()) return;

  const talentIds = actor.toState().starTalentIds ?? [];
  const hasTalent = (id: number): boolean => talentIds.some(t => starTalentEffectId(t) === id);
  // The native text only says "increase 10%/15%"; WEGO implements this as additive percentage points on the trigger rate. The recovery itself
  // still uses the stated 20% of the damage result, and the node is not mistakenly multiplied into an extra healing ratio.
  const triggerBonusBps = hasTalent(9790) || hasTalent(12203) ? 1_000 : 0;
  const lowHpTriggerBonusBps = actor.hp * BASIS_POINTS < actor.baseStats.maxHp * 5_000
    && (hasTalent(9794) || hasTalent(12207)) ? 1_500 : 0;
  const guaranteedByYuhun = sourceAbility?.soulFormula === true
    && (hasTalent(9797) || hasTalent(12210));

  for (const damage of damageEvents) {
    const target = battle.findUnit(damage.targetId);
    if (target === undefined || damage.amount <= 0) continue;

    const defeated = damage.hpAfter === 0 && !target.isActive();
    const triggered = defeated || guaranteedByYuhun || starTalentRoll(
      battle,
      collector,
      random,
      actionId,
      actor.id,
      target.id,
      nativeTalentId,
      "recovery",
      Math.min(BASIS_POINTS, 2_000 + triggerBonusBps + lowHpTriggerBonusBps),
    );
    if (!triggered || !actor.isActive()) continue;

    const amountBps = Math.min(BASIS_POINTS, 2_000 + (hasTalent(9790) || hasTalent(12203) ? 1_000 : 0));
    const amount = Math.floor(damage.amount * amountBps / BASIS_POINTS);
    if (amount <= 0) continue;

    // In the native text all three resources use the same 20% of the damage result; HP counts as life steal and also uses the user's own healing-received modifier.
    const healingReceivedBps = healingReceivedBpsOf(actor);
    applyResolvedHeal(collector, actionId, actor.id, actor, withHealingReceived(amount, healingReceivedBps), amount,
      undefined, undefined, healingReceivedBps);
    const mana = actor.restoreMp(amount);
    if (mana.after > mana.before) {
      collector.emit({
        type: "ManaRestored",
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        amount: mana.after - mana.before,
        mpBefore: mana.before,
        mpAfter: mana.after,
      });
    }
  }
}

export function applyWumingWindGuardLifecycle(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const target = targets[0];
  const isSoulRush = ability.id === "sect_wuming_gu_wind_guard_soul_rush"
    || ability.id === "sect_wuming_gu_soul_harvest_soul_rush";

  // Orange III requires Guiyuan to remove at least two dispellable statuses when HP is at 70% or more; the skill's own
  // fixed and chance-based removals run first, and this only makes up the missing count.
  if (isSoulRush
    && actor.hp * BASIS_POINTS >= actor.baseStats.maxHp * 7_000
    && (hasNativeStarTalent(actor, 9756) || hasNativeStarTalent(actor, 9769))
    && target !== undefined) {
    const removedCount = collector.events.filter((event) => (
      event.type === "StatusRemoved"
        && event.actionId === actionId
        && event.targetId === target.id
    )).length;
    const missing = Math.max(0, 2 - removedCount);
    if (missing > 0) {
      applyCleanse(
        battle,
        collector,
        actionId,
        actor.id,
        target,
        "all",
        missing,
        undefined,
        [],
        random,
      );
    }
  }

  const windBladeTalentId = [9757, 9770].find((nativeTalentId) => hasNativeStarTalent(actor, nativeTalentId));
  if (windBladeTalentId !== undefined && ability.id === "soul_wuming_gu_wind-blade") {
    // The node adds one round to the Mie Hun status that Fengren applied; it only extends the source statuses this skill actually
    // created, so Mie Hun from other sources on the team is not changed by mistake.
    const createdSoulErasureTargets = collector.events
      .filter((event): event is Extract<BattleEvent, { type: "StatusApplied" }> => (
        event.type === "StatusApplied"
          && event.actionId === actionId
          && event.sourceId === actor.id
          && event.statusId === "soulErasure"
      ))
      .map((event) => event.targetId);
    for (const targetId of [...new Set(createdSoulErasureTargets)]) {
      const targetUnit = battle.findUnit(targetId);
      const current = targetUnit?.statuses.find((status) => (
        status.statusId === "soulErasure" && status.sourceId === actor.id
      ));
      if (targetUnit === undefined || current === undefined) continue;
      const extended = { ...current, remainingRounds: current.remainingRounds + 1 };
      targetUnit.applyStatusInstance(extended);
      emitPhysicalStatusApplied(collector, actionId, actor.id, targetUnit, extended);
    }
    if (target !== undefined) {
      applyCleanse(battle, collector, actionId, actor.id, target, "positive", 1, undefined, [], random);
    }
  }

  // Brown: Fengren and Yunlong Sanxian dispel 1 buff from the chosen target; each other target hit has a 30% chance to lose 1 buff.
  if (hasNativeStarTalent(actor, 9725) && target !== undefined
    && (ability.id === "soul_wuming_gu_wind-blade" || ability.id === WUMING_CLOUD_TRIPLE)) {
    const hitIds = new Set(collector.events.flatMap(event => event.type === "DamageApplied" && event.actionId === actionId
      && event.sourceId === actor.id ? [event.targetId] : []));
    // Do not dispel again if Biyou I already dispelled the chosen target for Fengren.
    if (windBladeTalentId === undefined || ability.id === WUMING_CLOUD_TRIPLE) {
      applyCleanse(battle, collector, actionId, actor.id, target, "positive", 1, undefined, [], random, true);
    }
    for (const id of hitIds) {
      const other = battle.getUnit(id);
      if (id === target.id || other.side === actor.side) continue;
      applyCleanse(battle, collector, actionId, actor.id, other, "positive", 1, 3_000, [], random, true);
    }
  }
  // Chixiao II: after Gushen knocks out a target, damage results +20% for the next three rounds.
  if (hasNativeStarTalent(actor, 9748) || hasNativeStarTalent(actor, 9723)) {
    if (ability.id === "sect_wuming_gu_wind_guard_harvest"
      && starTalentActionDamageEvents(battle, collector, actionId, actor).some(event => event.hpAfter === 0)) {
      actor.starTalentBattle.wumingHarvestKillUntilRound = battle.round + 3;
    }
  }

  // Fenglin after a Yuhun spell and Fenglin on entry use the same status parameters; the star-sky node only declares
  // the status name, 3 rounds and 15% seal resistance, so no other lasting effect is invented.
  const windLinTalentId = [9758, 9771].find((nativeTalentId) => hasNativeStarTalent(actor, nativeTalentId));
  if (windLinTalentId !== undefined && ability.soulFormula === true && actor.isActive()) {
    applyStatus(
      battle,
      collector,
      actionId,
      actor.id,
      actor,
      { kind: "status", statusId: "windLin", remainingRounds: 3, amountBps: 1_500 },
      random,
      rules,
      ability,
      `star-talent.${windLinTalentId}`,
    );
  }

  const voidShadowTalentId = [9759, 9772].find((nativeTalentId) => hasNativeStarTalent(actor, nativeTalentId));
  if (voidShadowTalentId !== undefined && ability.id === "soul_wuming_gu_void-shadow" && actor.isActive()) {
    // The new stealth from Dunxu Ying itself must not be extended again by the node; every other current positive status is extended
    // by one round, so Chiyue (Yueying) is naturally covered by the same branch.
    for (const status of [...actor.statuses]) {
      if (!statusIsPositive(status)
        || status.statusId === "stealthed"
        || status.statusId === "unyielding" || status.statusId === "setImmortalityPhase"
        || status.statusId === "nightShadow") continue;
      const extended = { ...status, remainingRounds: status.remainingRounds + 1 };
      actor.applyStatusInstance(extended);
      emitPhysicalStatusApplied(collector, actionId, actor.id, actor, extended);
    }
  }

  applyWumingExtendableBuffLifecycle(battle, collector, actionId);
}

export function isWumingExtendableBuff(status: StatusInstance): boolean {
  if (status.statusId === "setDragonEmergence" || status.statusId === "danceFormation") return true;
  return status.statusId === "attackUp"
    && status.attackScope === "physical"
    && (status.sourceSkillId?.endsWith("_recovery_attack_rally") === true
      || status.sourceSkillId?.endsWith("_benediction_golden_chant") === true);
}

/** wuming Blue II: extends by four rounds only the Jiaolong Chuhai / Qielan Zhanqi buffs actually gained in this action. */
function applyWumingExtendableBuffLifecycle(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
): void {
  const talentOwners = battle.units.filter((unit) => (
    unit.isActive() && (hasNativeStarTalent(unit, 9752) || hasNativeStarTalent(unit, 9765)
      || hasSealNativeStarTalent(unit, 9791) || hasSealNativeStarTalent(unit, 12204))
  ));
  if (talentOwners.length === 0) return;

  const appliedEvents = collector.events.filter((event): event is Extract<BattleEvent, { type: "StatusApplied" }> => (
    event.type === "StatusApplied"
      && event.actionId === actionId
      && (event.statusId === "setDragonEmergence"
        || event.statusId === "danceFormation"
        || event.statusId === "attackUp")
  ));
  const seen = new Set<string>();
  for (const owner of talentOwners) {
    for (const event of appliedEvents.filter((candidate) => (
      eventTargetsWumingExtendableBuff(candidate, owner)
    ))) {
      // All three statuses are checked on the receiver; the node holder may be the caster or an ally the status is applied to.
      const recipient = owner;
      const key = `${recipient.id}:${event.statusId}:${event.sourceId}:${event.sourceSkillId ?? ""}`;
      if (seen.has(key)) continue;
      const current = recipient.statuses.find((status) => (
        status.statusId === event.statusId
          && status.sourceId === event.sourceId
          && status.sourceSkillId === event.sourceSkillId
          && isWumingExtendableBuff(status)
      ));
      if (current === undefined) continue;
      seen.add(key);
      const extended = { ...current, remainingRounds: current.remainingRounds + 4 };
      recipient.applyStatusInstance(extended);
      emitPhysicalStatusApplied(collector, actionId, owner.id, recipient, extended);
    }
  }
}

function eventTargetsWumingExtendableBuff(
  event: Extract<BattleEvent, { type: "StatusApplied" }>,
  owner: BattleUnit,
): boolean {
  // Jiaolong Chuhai, Qielan Zhanqi and Wuzhen take effect by the actual receiver, regardless of whether the caster holds the node.
  return event.targetId === owner.id;
}

export function applyWumingReturnBuffTransfer(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit | undefined,
  random: RandomSource,
): void {
  if (target === undefined || !target.isActive()) return;
  const source = battle.getUnit(sourceId);
  const removed = target.removeStatuses((status) => statusIsDispellable(status));
  for (const status of removed) {
    emitStatusRemovals(collector, actionId, sourceId, target.id, [status], "dispel");
    if (!statusIsPositive(status) || source.hasStatus("buffBlocked")) continue;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "star-talent.9768.transfer-buff",
    });
    const success = rollBps < 3_000;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: target.id,
      checkId: "star-talent.9768.transfer-buff",
      probabilityBps: 3_000,
      rollBps,
      success,
    });
    if (!success) continue;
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
      ...(status.statusId === "shield" ? { amount: status.amount } : {}),
    });
  }
}
