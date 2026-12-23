import { emitPhysicalStatusApplied } from "./star-talent-physical";
import { isStarMoonStatus, STAR_MOON_SKILL_ID } from "../skill-level";
import { Battle } from "../battle";
import { statusIsDispellable, statusIsNegative, statusIsPositive } from "../status-classes";
import { getStarBurst } from "../star-burst";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import { applyLingyueStarBurst } from "./lingyue";
import type { AbilityDefinition, AbilityEffect, BattleEvent, RoundOrders, StatusInstance, UnitId } from "../types";
import { applyDamage } from "./damage";
import { isWumingHaoming } from "./sect-wuming";
import { ALCOHOL_ONLY_STATUS_IDS, type EventCollector, type RandomSource, WUMING_WIND_GUARD_HAOMING_SKILL_ID, oppositeSide, readRoll } from "./shared";
import { applyStatus, isSealTypeStatusId } from "./status";
import { summonUnderworldCompanions } from "./summoned-units";
import { canSelectEnemy, removeStealth } from "./targets";

/** Jingang buhuai and the tianshi star burst waive the HP cost of the matching skills. */
export function skipsHpCost(unit: BattleUnit, round: number): boolean {
  const starBurst = unit.activeStarBurst(round);
  return starBurst === "qixing_fangcun/talisman_guard"
    || unit.statuses.some(status => status.statusId === "goldenIron" && status.noHpCost);
}

/** Extra targets from star bursts: chunyu sect skills +2, zhouhun shenxiao thunder +2, changkong feiji +1. */
export function starBurstTargetBonus(starBurst: string | undefined, ability: AbilityDefinition): number {
  if (starBurst === "nanhai_putuo/spring_rain" && ability.sectId === "nanhai_putuo") return 2;
  if (starBurst === "qixing_fangcun/curse_script" && ability.id === "sect_qixing_fangcun_curse_script_star_bolt") return 2;
  if (starBurst === "wanshou_ling/cleave" && ability.id === "sect_wanshou_ling_cleave_sky_hunt") return 1;
  return 0;
}

/** Clears non-seal debuffs; the xuanhu star burst also clears alcohol and medicine digestion. */
export function cleanseNonSealDebuffs(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  includeAlcohol: boolean,
): void {
  const removed = target.removeStatuses((status) => (
    (statusIsNegative(status) && statusIsDispellable(status) && !isSealTypeStatusId(status.statusId))
    || (includeAlcohol && ALCOHOL_ONLY_STATUS_IDS.has(status.statusId))
  ));
  for (const status of removed) {
            collector.emit({
              type: "StatusRemoved", removalReason: "dispel",
              actionId,
              sourceId,
              targetId: target.id,
              sourceSkillId: status.sourceSkillId, statusId: status.statusId,
              statusSourceId: status.sourceId,
            });
  }
}

/** Statuses added by a star burst always apply: the old status of the same name is removed first, with no hit check. */
function applyStarBurstStatus(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  statusId: "soulSevered" | "isolated" | "dragonGaze" | "reviveBlocked" | "stealthed" | "healingReversal",
  remainingRounds: number,
): void {
  target.removeStatuses((status) => status.statusId === statusId);
  const status = target.applyStatus({ kind: "status", statusId, remainingRounds }, sourceId);
  collector.emit({ type: "StatusApplied", actionId, sourceId, targetId: target.id, statusId: status.statusId, remainingRounds: status.remainingRounds });
}

/** Shadow strike star burst: enters stealth before acting, so skills such as backstab work this action; stealth is cancelled after the attack per stealth rules. */
export function applyShadowStrikeStarBurst(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition): void {
  if (actor.activeStarBurst(battle.round) !== "tianmo_li/shadow_strike" || actor.hasStatus("stealthed")
    || actor.actionSkipReason({ ...ability, requiresStatus: undefined }, battle.round) !== undefined) return;
  applyStarBurstStatus(collector, actionId, actor.id, actor, "stealthed", 1);
}

/** Star burst effects after an action resolves; dispatched by the school that activated the burst, while dragon gaze works through its status. */
export function applyStarBurstAfterAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const actionDamage = collector.events.filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
    event.type === "DamageApplied" && event.actionId === actionId && event.sourceId === actor.id && event.amount > 0
  ));
  const hitTargets = targets.filter((target) => target.side !== actor.side && actionDamage.some((event) => event.targetId === target.id));
  const primary = targets[0];
  const primaryHit = primary !== undefined && hitTargets.includes(primary);

  // Dragon gaze: attacking an invisible or stealthed unit clears its invisibility.
  if (actor.statuses.some(status => status.statusId === "dragonGaze" && status.remainingRounds === 3)) {
    for (const target of hitTargets) {
      if (target.hasStatus("stealthed")) removeStealth(target, collector, actionId);
    }
  }

  const starBurst = actor.activeStarBurst(battle.round);
  if (starBurst === undefined) return;
  const roll = (targetId: UnitId, probabilityBps: number): boolean => {
    const rollBps = readRoll(random, { round: battle.round, actionId, sourceId: actor.id, targetId, checkId: "star-burst" });
    const success = rollBps < probabilityBps;
    collector.emit({ type: "ChanceRolled", actionId, sourceId: actor.id, targetId, checkId: "star-burst", probabilityBps, rollBps, success });
    return success;
  };
  const status = (target: BattleUnit, effect: Extract<AbilityEffect, { kind: "status" }>) => {
    if (target.isActive()) applyStatus(battle, collector, actionId, actor.id, target, effect, random, rules, ability);
  };
  const generalAction = ability.id === "defend" || ability.id === "protect" || ability.id === "flee";

  switch (starBurst) {
    case "tiance/breakthrough":
      if (actor.level < 120 && ability.tags.includes("physical") && targets.length === 1 && actor.isActive()) {
        applyDamage(battle, collector, { actionId, sourceId: actor.id, targetId: actor.id,
          damageKind: "direct", basePower: Math.floor(actor.baseStats.maxHp * 500 / BASIS_POINTS),
          trigger: "self-sacrifice" }, random, rules);
      }
      return;
    case "tiance/hidden_edge": {
      // A single-target physical attack that knocks the target down puts it into 3 rounds of duanhun.
      const knockedDown = actionDamage.some((event) => event.targetId === primary?.id && event.hpAfter === 0);
      if (primary && knockedDown && targets.length === 1 && ability.tags.includes("physical") && primary.condition === "downed") {
        applyStarBurstStatus(collector, actionId, actor.id, primary, "soulSevered", 3);
      }
      return;
    }
    case "tianmo_li/swift_seal":
      if (!generalAction && actor.isActive()) applyStarBurstStatus(collector, actionId, actor.id, actor, "stealthed", 3);
      return;
    case "lingxiao_tiangong/thunder_guard": {
      // Jingleizhan or luanshenzhan by the unit's own point build: jingleizhan when strength is not below magic, otherwise luanshenzhan.
      const points = actor.toState().attributePoints;
      const physical = (points?.strength ?? 0) >= (points?.intellect ?? 0);
      const rounds = 2;
      const effect: Extract<AbilityEffect, { kind: "status" }> = physical
        ? { kind: "status", statusId: "thunderShock", remainingRounds: rounds, amount: 20, defenseScope: "physical" }
        : { kind: "status", statusId: "chaosMark", remainingRounds: rounds, amount: 20 };
      if (primaryHit) status(primary, effect);
      if (starBurst === "lingxiao_tiangong/thunder_guard") {
        for (const target of hitTargets.filter(target => target !== primary).slice(0, 2)) {
          if (target !== primary && roll(target.id, 3_000)) status(target, effect);
        }
      }
      return;
    }
    case "lingxiao_tiangong/wind_lightning": {
      // Wind-thunder star burst: when the gale thunder hits a target carrying the caster's own yanpo, the damage result is
      // splashed at (yanpo stacks + 1) x 20% to two random enemy units. This uses the resolved
      // DamageApplied.amount and adds a direct segment so the "damage result" does not pass magic defense again.
      if (ability.id !== "sect_lingxiao_tiangong_wind_lightning_wind_call" || !primaryHit) return;
      const marksOnDown = primary?.starTalentBattle.marksOnDown;
      const primaryFlameSoul = [...(primary?.statuses ?? []), ...(marksOnDown?.actionId === actionId ? marksOnDown.marks : [])].find((entry): entry is Extract<StatusInstance, { statusId: "thunderSoul" | "flameSoul" }> => (
        entry.statusId === "flameSoul" && entry.sourceId === actor.id
      ));
      const originalDamage = primary === undefined
        ? undefined
        : actionDamage.find((event) => event.targetId === primary.id && event.damageKind === "magic");
      if (primaryFlameSoul === undefined || originalDamage === undefined || originalDamage.amount <= 0) return;

      const candidates = battle.unitsOn(oppositeSide(actor.side))
        .filter((target) => canSelectEnemy(actor, target, ability) && target !== primary && !hitTargets.includes(target));
      const splashAmount = Math.floor(originalDamage.amount * (primaryFlameSoul.stacks + 1) * 2_000 / BASIS_POINTS);
      for (let index = 0; index < 2 && candidates.length > 0; index += 1) {
        const rollBps = readRoll(random, {
          round: battle.round,
          actionId,
          sourceId: actor.id,
          targetId: actor.id,
          checkId: "star-burst",
          hitIndex: index + 1,
        });
        const selectedIndex = Math.min(candidates.length - 1, Math.floor(rollBps * candidates.length / BASIS_POINTS));
        const [target] = candidates.splice(selectedIndex, 1);
        if (target === undefined) continue;
        applyDamage(battle, collector, {
          actionId,
          sourceId: actor.id,
          targetId: target.id,
          damageKind: "direct",
          basePower: splashAmount,
          abilityId: undefined,
          trigger: "equipment-splash",
          // The extra star burst segment borrows the equipment-splash trigger; it still belongs to this action and is active damage.
          damageOrigin: "active",
          hitIndex: index + 1,
        }, random, rules);
      }
      return;
    }
    case "lingxiao_tiangong/exorcist_seal":
      if (primaryHit && primary.isActive()) applyStarBurstStatus(collector, actionId, actor.id, primary, "isolated", 3);
      for (const target of hitTargets) {
        if (target !== primary && target.isActive() && roll(target.id, 3_000)) applyStarBurstStatus(collector, actionId, actor.id, target, "isolated", 3);
      }
      return;
    case "mowang_shan/red_flame":
      // The selected target always gets 4 rounds of magic poison; other hit targets get it with 60% chance.
      for (const target of hitTargets) {
        if (target === primary || roll(target.id, 6_000)) {
          status(target, { kind: "status", statusId: "poison", remainingRounds: 4, amount: 240 });
        }
      }
      return;
    case "pansi_ling/mourning_song":
      if (ability.sectId === "pansi_ling" && primary?.side !== actor.side && primary?.isActive()) {
        status(primary, { kind: "status", statusId: "poison", remainingRounds: 3, amount: 200 });
      }
      return;
    case "pansi_ling/silk_bind": {
      // For targets hit by the seal spell, the first healing they receive this round becomes HP loss.
      const sealedIds = new Set(collector.events.flatMap((event) => (
        event.type === "StatusApplied" && event.actionId === actionId && isSealTypeStatusId(event.statusId) ? [event.targetId] : []
      )));
      for (const target of targets) {
        if (sealedIds.has(target.id)) applyStarBurstStatus(collector, actionId, actor.id, target, "healingReversal", 1);
      }
      return;
    }
    case "wuming_gu/wind_guard": {
      // Removes all positive statuses from the primary target and applies 3 rounds of huiming.
      if (!primaryHit || !primary.isActive()) return;
      for (const removed of primary.removeStatuses((entry) => statusIsPositive(entry) && statusIsDispellable(entry))) {
        collector.emit({ type: "StatusRemoved", removalReason: "dispel", actionId, sourceId: actor.id, targetId: primary.id, statusId: removed.statusId, sourceSkillId: removed.sourceSkillId });
      }
      // The huiming of the fenghu star burst is the same status as that of qianren xihun: it also blocks life-saving and divine revival, and does not overwrite a longer existing huiming.
      const existingHaoming = primary.statuses.find(isWumingHaoming);
      if (existingHaoming !== undefined && existingHaoming.remainingRounds >= 3) return;
      primary.removeStatuses(isWumingHaoming);
      const haoming = primary.applyStatus({ kind: "status", statusId: "reviveBlocked", remainingRounds: 3 }, actor.id,
        false, false, WUMING_WIND_GUARD_HAOMING_SKILL_ID);
      collector.emit({ type: "StatusApplied", actionId, sourceId: actor.id, targetId: primary.id, statusId: haoming.statusId,
        sourceSkillId: haoming.sourceSkillId, remainingRounds: haoming.remainingRounds });
      return;
    }
    case "youming_difu/spirit_link":
      if (ability.sectId === "youming_difu" || ability.effect?.kind === "soulFormula") {
        summonUnderworldCompanions(battle, collector, actionId, actor.id, random, 2);
      }
      return;
    case "wuliang/recovery":
      // Healed targets lose non-seal debuffs as well as alcohol and medicine digestion.
      for (const target of targets) {
        if (collector.events.some((event) => event.type === "HealApplied" && event.actionId === actionId && event.targetId === target.id)) {
          cleanseNonSealDebuffs(collector, actionId, actor.id, target, true);
        }
      }
      return;
  }
}

/** Star bursts switched on with an order take effect before the round starts by spending star burst points, without using the action; they do not activate with too few points or when the unit is down. */
export function activateStarBursts(battle: Battle, collector: EventCollector, orders: RoundOrders, random: RandomSource): void {
  for (const order of orders) {
    if (!order.starBurst) continue;
    const unit = battle.findUnit(order.actorId);
    const definition = unit ? getStarBurst(unit.toState()) : undefined;
    if (!unit || !definition || unit.condition !== "active") continue;
    const change = unit.activateStarBurst(definition.cost, battle.round);
    if (!change) continue;
    collector.emit({ type: "StarBurstActivated", unitId: unit.id, cost: definition.cost, before: change.before, after: change.after });
    if (unit.activeStarBurst(battle.round)?.startsWith("lingyue/")) applyLingyueStarBurst(battle, collector, unit, random);
    // Sword intent star burst: gains [xingyue] in the activation round, with the same magnitude as xingyue poyun.
    if (unit.activeStarBurst(battle.round) === "zhenyuan_wuzhuang/sword_intent" && !unit.statuses.some(isStarMoonStatus)) {
      emitPhysicalStatusApplied(collector, `r${battle.round}-start`, unit.id, unit, unit.applyStatus({
        kind: "status", statusId: "attackUp", remainingRounds: 1, amountBps: 2_000, attackScope: "physical",
      }, unit.id, false, false, STAR_MOON_SKILL_ID));
    }
    // Raging sea star burst: enters 3 rounds of dragon gaze after activation.
    if (unit.activeStarBurst(battle.round) === "donghai_longgong/deep_current") {
      applyStarBurstStatus(collector, `r${battle.round}-start`, unit.id, unit, "dragonGaze", 3);
    }
  }
}
