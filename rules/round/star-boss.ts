import { canSelectEnemy } from "./targets";
import { Battle } from "../battle";
import { BOSS_SCRIPTS, bossPhase, STAR_BOSS_REVIVE_HP_BPS, STAR_BOSS_SINGLE_POWER, STAR_BOSS_SPELL_POWER } from "../star-boss-scripts";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import type { BattleUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, RoundOrders, StatusInstance, UnitId } from "../types";
import { applyDamage } from "./damage";
import { applyManaDamage } from "./damage-reactions";
import { applyEffect } from "./effects";
import { type EventCollector, type RandomSource, oppositeSide, readRoll } from "./shared";
import { applyStatus } from "./status";

/**
 * Shouts at round start: a boss whose command carries bossShout and that is still on the field shouts its line and records it, without using its action.
 * The warned ultimate of the next round is cast by the monster move logic from this record (see the boss scripts in monster-ai.ts).
 */
export function announceBossShouts(battle: Battle, collector: EventCollector, orders: RoundOrders): void {
  for (const order of orders) {
    if (!order.bossShout) continue;
    const unit = battle.findUnit(order.actorId);
    const script = unit?.toState().aiProfile?.bossScript;
    const phase = script ? bossPhase(script, order.bossShout.phaseId) : undefined;
    if (!unit || !phase || unit.condition !== "active") continue;
    const targetIds = order.bossShout.targetIds;
    (battle.bossShouts[unit.id] ??= []).push({ phaseId: phase.id, round: battle.round, ...(targetIds ? { targetIds: [...targetIds] } : {}) });
    collector.emit({
      type: "BossShouted", unitId: unit.id, phaseId: phase.id, speaker: phase.speaker, line: phase.line,
      ...(phase.abilityId ? { abilityId: phase.abilityId } : {}),
      ...(targetIds ? { targetIds: [...targetIds] } : {}),
    });
  }
}

/** Boss phase damage reduction: until a phase with reduction passes (until the ultimate is cast if it has one, otherwise until the shout), damage the boss takes from the other side is reduced by this (basis points). */
export function bossGuardBps(battle: Battle, target: BattleUnit): number {
  const script = target.toState().aiProfile?.bossScript;
  if (!script) return 0;
  const records = battle.bossShouts[target.id] ?? [];
  return (BOSS_SCRIPTS[script] ?? []).reduce((total, phase) => {
    if (!phase.guardBps) return total;
    const passed = records.some((record) => record.phaseId === phase.id && (!phase.abilityId || record.castRound !== undefined));
    return passed ? total : total + phase.guardBps;
  }, 0);
}

/** Resolution of a warned ultimate. Damage and healing use normal resolution (spell damage formula, group attack coefficient, absorption and critical as usual); this only handles targets, hits, multipliers and fixed damage. */
export function applyStarBossSkill(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  effect: Extract<AbilityEffect, { kind: "starBossSkill" }>,
  targets: BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility: AbilityDefinition | undefined,
): void {
  const source = battle.getUnit(sourceId);
  const params = effect.params ?? {};
  // Record that the ultimate was cast: a phase that retries until cast stops retrying and its phase damage reduction ends; per-cast power changes count previous casts.
  const script = source.toState().aiProfile?.bossScript;
  const records = (battle.bossShouts[sourceId] ?? [])
    .filter((record) => script !== undefined && bossPhase(script, record.phaseId)?.abilityId === sourceAbility?.id);
  const castsBefore = records.filter((record) => record.castRound !== undefined).length;
  const latest = records[records.length - 1];
  if (latest) latest.castRound ??= battle.round;

  const foes = () => battle.unitsOn(oppositeSide(source.side)).filter(unit => canSelectEnemy(source, unit, sourceAbility));
  const allies = () => battle.unitsOn(source.side);
  const roll = (targetId: UnitId, hitIndex = 0) => readRoll(random, { round: battle.round, actionId, sourceId, targetId, checkId: "star.boss", hitIndex });
  const pick = (pool: BattleUnit[], count: number) => pool
    .map(unit => ({ unit, order: roll(unit.id, 1) }))
    .sort((left, right) => left.order - right.order || left.unit.id.localeCompare(right.unit.id))
    .slice(0, count).map(entry => entry.unit);
  const hurt = source.hp * 2 <= source.baseStats.maxHp;
  const spell = (hitTargets: BattleUnit[], basePower: number) => {
    if (hitTargets.length === 0 || !source.isActive()) return;
    applyEffect(battle, collector, actionId, sourceId, { kind: "damage", damageKind: "magic", basePower }, hitTargets, random, rules, sourceAbility);
  };
  const strike = (hitTargets: BattleUnit[], damageMultiplierBps?: number) => {
    if (hitTargets.length === 0 || !source.isActive()) return;
    applyEffect(battle, collector, actionId, sourceId, {
      kind: "damage", damageKind: "physical", basePower: 0, ...(damageMultiplierBps ? { damageMultiplierBps } : {}),
    }, hitTargets, random, rules, sourceAbility);
  };
  const direct = (target: BattleUnit, amount: number) => applyDamage(battle, collector, {
    actionId, sourceId, targetId: target.id, damageKind: "direct", basePower: Math.max(1, Math.floor(amount)),
    element: sourceAbility?.element, abilityId: sourceAbility?.id,
  }, random, rules);
  const status = (target: BattleUnit, part: Extract<AbilityEffect, { kind: "status" }>) =>
    applyStatus(battle, collector, actionId, sourceId, target, part, random, rules, sourceAbility);
  const heal = (healTargets: BattleUnit[], hpBps: number) => {
    const living = healTargets.filter(unit => unit.isActive());
    if (living.length > 0) applyEffect(battle, collector, actionId, sourceId, { kind: "heal", amount: 0, maxHpBps: hpBps }, living, random, rules, sourceAbility);
  };
  const single = () => targets.find(unit => unit.isTargetable()) ?? pick(foes(), 1)[0];
  const fixedAmount = () => source.level * (params.perLevel ?? 0)
    * (params.perAlly ? allies().filter(unit => unit.kind === "hero" && unit.isActive()).length : 1)
    * (params.halveWhenHurt && hurt ? 0.5 : 1);
  const steppedPower = () => Math.max(STAR_BOSS_SPELL_POWER * 0.4,
    (params.power ?? STAR_BOSS_SPELL_POWER) * (BASIS_POINTS + (params.powerStepBps ?? 0) * castsBefore) / BASIS_POINTS);

  switch (effect.skill) {
    case "multiHit": {
      // Combo: repeated basic attacks on the named target, stopping when it falls.
      const target = single();
      for (let hit = 0; hit < (params.count ?? 1) && target?.isActive() && source.isActive(); hit++) strike([target], params.multiplierBps);
      return;
    }
    case "groupSpell":
      for (let wave = 0; wave < (params.count ?? 1); wave++) {
        const hitTargets = foes();
        spell(hitTargets, steppedPower());
        if (params.mpDrainBps) {
          for (const target of hitTargets) applyManaDamage(collector, actionId, sourceId, target, Math.floor(target.baseStats.maxMp * params.mpDrainBps / BASIS_POINTS));
        }
      }
      return;
    case "groupPhysical":
      strike(foes());
      return;
    case "guxing": {
      // Guxing Zhaoming: damage doubles for each enemy hero that is down.
      const downed = battle.unitsOn(oppositeSide(source.side)).filter(unit => unit.kind === "hero" && unit.condition === "downed").length;
      spell(foes(), STAR_BOSS_SPELL_POWER * 2 ** downed);
      return;
    }
    case "chengtian":
      // Chengtian Zhiyou: rolled per target, half are fully healed and half take doubled single-target spell damage.
      for (const target of targets.filter(unit => unit.isTargetable())) {
        if (roll(target.id) < BASIS_POINTS / 2) heal([target], BASIS_POINTS);
        else spell([target], STAR_BOSS_SINGLE_POWER * 2);
      }
      return;
    case "revive": {
      const downed = allies().filter(unit => unit.kind === "hero" && unit.condition === "downed");
      if (downed.length > 0) {
        applyEffect(battle, collector, actionId, sourceId, { kind: "revive", hpPercentBps: STAR_BOSS_REVIVE_HP_BPS }, downed, random, rules, sourceAbility);
      }
      // Enemy heroes in non-player battles leave when defeated: the raise skill brings knocked-out heroes back to the field; those who left by escaping do not count.
      for (const unit of allies().filter(unit => unit.kind === "hero" && unit.condition === "exited" && unit.hp === 0)) {
        const hpAfter = unit.reviveExitedForScript(Math.floor(unit.baseStats.maxHp * STAR_BOSS_REVIVE_HP_BPS / BASIS_POINTS));
        if (hpAfter !== null) collector.emit({ type: "HeroRevived", actionId, sourceId, targetId: unit.id, hpAfter });
      }
      return;
    }
    case "seal": {
      // Seal: picks a random unsealed target; the seal rolls hit as usual and can be resisted.
      const pool = foes().filter(unit => (!params.targetKind || unit.kind === params.targetKind) && !unit.hasStatus("sealed"));
      const count = hurt && params.countWhenHurt !== undefined ? params.countWhenHurt : params.count ?? 1;
      for (const target of pick(pool, count)) {
        status(target, { kind: "status", statusId: "sealed", remainingRounds: params.rounds ?? 1, ...(params.restriction ? { restriction: params.restriction } : {}) });
      }
      return;
    }
    case "groupStatus":
      for (const target of foes()) status(target, { kind: "status", statusId: params.statusId ?? "itemSealed", remainingRounds: params.rounds ?? 1 } as Extract<AbilityEffect, { kind: "status" }>);
      return;
    case "fixedGroup": {
      const amount = fixedAmount();
      for (const target of foes()) direct(target, amount);
      if (params.burnRounds) {
        const burned = pick(foes(), 1)[0];
        if (burned) status(burned, { kind: "status", statusId: "poison", remainingRounds: params.burnRounds, amount: source.level * 2 });
      }
      return;
    }
    case "currentHpStrike": {
      // Shui Man Ze Yi: hits the unit with the highest HP, removing a ratio of its current HP.
      const target = foes().sort((left, right) => right.hp - left.hp || left.id.localeCompare(right.id))[0];
      if (target) direct(target, target.hp * (params.hpBps ?? 0) / BASIS_POINTS);
      return;
    }
    case "maxHpStrike": {
      const target = single();
      if (target) direct(target, target.baseStats.maxHp * (params.hpBps ?? 0) / BASIS_POINTS);
      return;
    }
    case "groupHeal":
      heal(allies(), params.hpBps ?? 0);
      return;
    case "healLowest": {
      const lowest = allies().filter(unit => unit.isActive())
        .sort((left, right) => left.hp / Math.max(1, left.baseStats.maxHp) - right.hp / Math.max(1, right.baseStats.maxHp) || left.id.localeCompare(right.id))[0];
      if (lowest) heal([lowest], BASIS_POINTS);
      return;
    }
    case "manaDrain":
      for (const target of foes()) applyManaDamage(collector, actionId, sourceId, target, target.mp);
      return;
    case "bianshen": {
      // Odd rounds turn into a turtle (big magic reduction), even rounds into a monkey (big physical reduction); the previous transformation is removed first.
      const damageKind = battle.round % 2 === 1 ? "magic" : "physical";
      source.removeStatuses((instance: StatusInstance) => instance.statusId === "damageReduction" && instance.sourceSkillId === sourceAbility?.id);
      status(source, { kind: "status", statusId: "damageReduction", remainingRounds: params.rounds ?? 2, amountBps: params.hpBps ?? 0, damageKind });
      return;
    }
    case "weather": {
      // Hufeng Huanyu: one of three weathers, fire, thunder or water, at random.
      const weather = Math.floor(roll(sourceId, 2) * 3 / BASIS_POINTS);
      if (weather === 0) for (const target of foes()) direct(target, fixedAmount());
      else if (weather === 1) spell(foes(), STAR_BOSS_SPELL_POWER);
      else heal(allies(), params.hpBps ?? 0);
      return;
    }
  }
}
