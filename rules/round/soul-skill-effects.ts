import { starTalentEffectId } from "../star-talents";
import { higherPoints, hasSoulSkill, SOUL_SKILL, soulPointsChanceBps } from "../soul-skills";
import { getAbility } from "../abilities";
import { Battle } from "../battle";
import { tamingOf } from "../beast-taming";
import { statusIsDispellable, statusIsNegative, statusIsPositive } from "../status-classes";
import { isSingleTargetSpell, hasSneakAttack } from "../summon-skills";
import { evaluateStarTalentPhysical } from "../star-talent-physical";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { SoulStatusId, AbilityDefinition, AbilityEffect, StatusInstance, SummonSkillCheckId } from "../types";
import { applyDamage, isGroupMagicAbility } from "./damage";
import { hasTianceAmbush } from "./sect-tiance";
import { type DamageRequest, type EventCollector, type RandomSource, readRoll } from "./shared";
import { starTalentRoll } from "./star-talent-physical";
import { applyStatus, emitStatusRemovals } from "./status";
import { bookEnemies, isMeleePhysical, rollSummonChance } from "./summon-skill-effects";

export function applySoulCounterAttack(
  battle: Battle,
  collector: EventCollector,
  request: DamageRequest,
  source: BattleUnit,
  target: BattleUnit,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (
    request.trigger !== undefined
    || request.actionId === undefined
    || source.side === target.side
    || !source.isTargetable()
    || !target.isActive()
    || hasSneakAttack(source)
    || hasTianceAmbush(source)
  ) {
    return;
  }
  const counter = target.statuses.find(
    (status): status is Extract<StatusInstance, { statusId: "counterAttack" }> => status.statusId === "counterAttack",
  );
  if (counter === undefined) return;
  const bait = counter.sourceSkillId !== undefined && getAbility(counter.sourceSkillId)?.nativeSkillId === 1105;
  if (bait) {
    if (request.abilityId === "useItem" || (request.abilityId && getAbility(request.abilityId)?.tags.includes("hidden-weapon"))) return;
  } else if (request.damageKind !== "physical" || !isMeleePhysical(request, source)) return;
  const rollBps = readRoll(random, {
    round: battle.round,
    actionId: request.actionId,
    sourceId: target.id,
    targetId: source.id,
    checkId: "sect-status",
  });
  const success = rollBps < counter.chanceBps;
  collector.emit({
    type: "ChanceRolled",
    actionId: request.actionId,
    sourceId: target.id,
    targetId: source.id,
    checkId: "sect-status",
    probabilityBps: counter.chanceBps,
    rollBps,
    success,
  });
  if (!success) return;
  const basicAttack = getAbility("basicAttack").effect;
  const basePower = basicAttack?.kind === "damage" ? basicAttack.basePower : 0;
  applyDamage(battle, collector, {
    actionId: request.actionId,
    sourceId: target.id,
    targetId: source.id,
    damageKind: "physical",
    basePower: Math.max(1, Math.floor(basePower * counter.damageMultiplierBps / BASIS_POINTS)),
    targetCount: 1,
    trigger: "counterattack",
    recordSpellMark: false,
  }, random, rules);

  // The counter status from Paozhuan Yinyu (native skill 1105) normally ends after one counterattack. Orange II only lets the same
  // status instance be kept once more; if the retention roll fails or it was already kept, the status is consumed.
  const retentionTalent = evaluateStarTalentPhysical({
    actor: target.toState(),
    abilityId: "",
  }).rules.find((rule) => starTalentEffectId(rule.nativeTalentId) === 8559 || starTalentEffectId(rule.nativeTalentId) === 8572);
  const retained = retentionTalent !== undefined
    && counter.starTalentRetentionUsed !== true
    && starTalentRoll(
      battle,
      collector,
      random,
      request.actionId,
      target.id,
      source.id,
      retentionTalent.nativeTalentId,
      "counter-retain",
      5_000,
    );
  if (retained) {
    target.applyStatusInstance({ ...counter, starTalentRetentionUsed: true });
    return;
  }

  const removed = target.removeStatuses((status) => status.statusId === "counterAttack", 1);
  emitStatusRemovals(collector, request.actionId, target.id, target.id, removed);
}

export function soulTargetHasActed(collector: EventCollector, target: BattleUnit): boolean {
  return collector.events.some(event => event.type === "ActionStarted" && event.actorId === target.id);
}

/** Current ratio of a soul-skill special status (revenge, echo, dragon grudge); echo takes effect from the round after it is applied. */
function soulStatusBps(unit: BattleUnit, statusId: "soulRevenge" | "soulEcho", round: number): number {
  const status = unit.statuses.find((entry): entry is Extract<StatusInstance, { statusId: SoulStatusId }> => entry.statusId === statusId);
  return status !== undefined && (status.activeFromRound ?? 0) <= round ? status.amountBps : 0;
}

/** Writes or updates a soul-skill special status and emits a status event. */
function putSoulStatus(
  collector: EventCollector, actionId: string, unit: BattleUnit,
  statusId: "soulRevenge" | "soulEcho", skill: string, amountBps: number, remainingRounds: number, activeFromRound?: number,
): void {
  unit.applyStatusInstance({ statusId, sourceId: unit.id, sourceSkillId: `soul-${skill}`, remainingRounds, amountBps,
    ...(activeFromRound === undefined ? {} : { activeFromRound }) });
  collector.emit({ type: "StatusApplied", actionId, sourceId: unit.id, targetId: unit.id, statusId,
    sourceSkillId: `soul-${skill}`, remainingRounds });
}

export function applySoulEntry(
  battle: Battle, collector: EventCollector, actionId: string, unit: BattleUnit, random: RandomSource, rules: CombatRulesConfig,
): void {
  if (unit.kind !== "summon" || !unit.isActive()) return;
  syncSoulRevenge(battle, collector, actionId);
  if (unit.hasSummonSkill("stand-forward")) {
    const owner = unit.summonOwnerId ? battle.findUnit(unit.summonOwnerId) : undefined;
    const shield = { statusId: "shield", sourceId: unit.id, sourceSkillId: "stand-forward",
      amount: unit.level * 8, remainingRounds: 2,
      standForwardSpeed: !!owner && unit.effectiveStats().speed < owner.effectiveStats().speed } as const;
    unit.applyStatusInstance(shield);
    collector.emit({ type: "StatusApplied", actionId, targetId: unit.id, ...shield });
  }
  if (hasSoulSkill(unit, "burning-spirit") && battle.mode === "pvp") {
    const afflicted = battle.unitsOn(unit.side).filter(ally => ally.isActive() && ally.statuses.some(statusIsNegative));
    if (afflicted.length < SOUL_SKILL.burningSpiritAbnormalUnits) return;
    const cost = Math.floor(unit.hp * SOUL_SKILL.burningSpiritHpCostBps / BASIS_POINTS);
    const change = unit.setResource("hp", unit.hp - cost);
    if (change.before > change.after) {
      collector.emit({ type: "DamageApplied", actionId, sourceId: unit.id, targetId: unit.id, damageKind: "direct",
        basePower: change.before - change.after, amount: change.before - change.after, hpBefore: change.before,
        hpAfter: change.after, trigger: "self-sacrifice", damageOrigin: "passive" });
    }
    for (const ally of afflicted) {
      for (const removed of ally.removeStatuses(status => statusIsNegative(status) && statusIsDispellable(status))) {
        collector.emit({ type: "StatusRemoved", removalReason: "dispel", actionId, sourceId: unit.id, targetId: ally.id,
          ...(removed.statusId === "poison" ? { poisonKind: removed.poisonKind ?? "summon" } : {}),
          statusId: removed.statusId, statusSourceId: removed.sourceId, sourceSkillId: removed.sourceSkillId });
      }
    }
    unit.removeStatuses(status => status.statusId === "resting");
    unit.applyStatusInstance({ statusId: "resting", sourceSkillId: "soul-burning-spirit", sourceId: unit.id,
      remainingRounds: SOUL_SKILL.burningSpiritRestRounds, activeFromRound: battle.round });
    collector.emit({ type: "StatusApplied", actionId, sourceId: unit.id, targetId: unit.id, statusId: "resting",
      sourceSkillId: "soul-burning-spirit", remainingRounds: SOUL_SKILL.burningSpiritRestRounds });
  }
}

/** Fa Cheng, Long Xi: target priority for group spells; the target count stays the same, only non-chosen slots are replaced. */
export function applySoulTargetPriority(
  battle: Battle, collector: EventCollector, random: RandomSource, actionId: string,
  actor: BattleUnit, ability: AbilityDefinition, targets: BattleUnit[],
): BattleUnit[] {
  if (targets.length < 2 || !isGroupMagicAbility(ability)
    || !hasSoulSkill(actor, "spell-punish") && !hasSoulSkill(actor, "dragon-breath")) return targets;
  const result = [...targets];
  const pool = () => bookEnemies(battle, actor, result[0]!.id).filter(unit => !result.includes(unit));
  if (hasSoulSkill(actor, "spell-punish") && rollSummonChance(battle, collector, random, actionId, actor.id, actor.id,
    "soul.spell-punish", soulPointsChanceBps(SOUL_SKILL.spellPunishChanceBps, actor.toState().attributePoints?.intellect, actor.level))) {
    for (let index = 1; index < result.length; index += 1) {
      if (result[index]!.kind === "summon") continue;
      const pet = pool().filter(unit => unit.kind === "summon").sort((left, right) => left.id.localeCompare(right.id))[0];
      if (pet) result[index] = pet;
    }
  }
  if (hasSoulSkill(actor, "dragon-breath")) {
    for (let index = 1; index < result.length; index += 1) {
      if (!rollSummonChance(battle, collector, random, actionId, actor.id, result[index]!.id,
        "soul.dragon-breath", SOUL_SKILL.dragonBreathChanceBps)) continue;
      const lowest = pool().sort((left, right) => left.hp - right.hp || left.id.localeCompare(right.id))[0];
      if (lowest && lowest.hp < result[index]!.hp) result[index] = lowest;
    }
  }
  return result;
}

/**
 * Soul skill contributions to damage dealt.
 */
export function soulDamageResultBonusBps(battle: Battle, request: DamageRequest, source: BattleUnit, target: BattleUnit): number {
  if (source.side === target.side || request.damageKind !== "physical" && request.damageKind !== "magic") return 0;
  let bonus = 0;
  if (hasSoulSkill(source, "swan-feather")) bonus -= SOUL_SKILL.selfDamagePenaltyBps;
  if (hasSoulSkill(source, "burning-spirit")) bonus -= SOUL_SKILL.selfDamagePenaltyBps;
  if (hasSoulSkill(source, "dragon-grudge")) bonus -= SOUL_SKILL.dragonGrudgeDamagePenaltyBps;
  if (request.damageKind === "physical" && hasSoulSkill(source, "revenge")) bonus += soulStatusBps(source, "soulRevenge", battle.round);
  if (request.damageKind === "physical" && request.trigger === undefined && hasSoulSkill(source, "reverse-scale")) {
    const gap = (target.toState().attributePoints?.guard ?? 0) - (source.toState().attributePoints?.guard ?? 0);
    const scale = Math.min(SOUL_SKILL.reverseScaleMaxBps, Math.max(0, gap) * SOUL_SKILL.reverseScalePerPointBps);
    bonus += target.kind === "hero" ? Math.floor(scale / 2) : scale;
  }
  if (hasSoulSkill(source, "venom-silence") && target.hasStatus("poison")) bonus += SOUL_SKILL.venomSilenceBps;
  if (request.damageKind === "magic" && hasSoulSkill(source, "echo")) bonus += soulStatusBps(source, "soulEcho", battle.round);
  return bonus;
}

/**
 * Echo checks the whole spell action, including each hit of multi-target spells.
 */
export function settleSoulAfterAction(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
): void {
  if (actor.isActive() && hasSoulSkill(actor, "echo")
    && (isGroupMagicAbility(ability) || isSingleTargetSpell(ability.id)) && collector.events.some(event => (
    (event.type === "DamageAbsorbed" || event.type === "DamageEvaded")
      && event.sourceId === actor.id && event.actionId === actionId))) {
    putSoulStatus(collector, actionId, actor, "soulEcho", "echo", SOUL_SKILL.echoBps, 2, battle.round + 1);
  }
  syncSoulRevenge(battle, collector, actionId);
}

export function syncSoulRevenge(battle: Battle, collector: EventCollector, actionId: string): void {
  for (const unit of battle.units) {
    if (unit.kind !== "summon" || !unit.hasSummonSkill("soul-revenge")) continue;
    const current = soulStatusBps(unit, "soulRevenge", battle.round);
    if (unit.soulBattle.revengeLost === true || !unit.isActive()) {
      if (current === 0) continue;
      for (const removed of unit.removeStatuses(status => status.statusId === "soulRevenge")) {
        collector.emit({ type: "StatusRemoved", actionId, sourceId: unit.id, targetId: unit.id,
          statusId: removed.statusId, sourceSkillId: removed.sourceSkillId });
      }
      continue;
    }
    const fallen = battle.unitsOn(unit.side).filter(ally => ally.id !== unit.id && ally.kind === "summon"
      && ally.soulBattle.knockedOut === true).length;
    const desired = Math.min(SOUL_SKILL.revengeMaxStacks, fallen) * SOUL_SKILL.revengePerStackBps;
    if (desired > current) putSoulStatus(collector, actionId, unit, "soulRevenge", "revenge", desired, SOUL_SKILL.wholeBattleRounds);
  }
}

/**
 * Break effects use the selected target. Damage-triggered effects also apply to follow-up hits.
 */
export function applySoulSkillsOnHit(
  battle: Battle, collector: EventCollector, request: DamageRequest, source: BattleUnit, target: BattleUnit,
  actualHealthDamage: number, primaryAttack: boolean, random: RandomSource, rules: CombatRulesConfig,
): void {
  if (source.side === target.side || !source.isActive() || !target.isActive() || source.kind !== "summon") return;
  const actionId = request.actionId ?? "round-end";
  const points = source.toState().attributePoints;
  const acted = soulTargetHasActed(collector, target);
  const roll = (checkId: SummonSkillCheckId, chanceBps: number) => rollSummonChance(
    battle, collector, random, actionId, source.id, target.id, checkId, chanceBps, request.hitIndex);
  const debuff = (effect: Extract<AbilityEffect, { kind: "status" }>, skill: string) => applyStatus(
    battle, collector, actionId, source.id, target, effect, random, rules, undefined, `soul-${skill}`);

  if (primaryAttack && request.isPrimaryTarget !== false && request.damageKind === "physical" && hasSoulSkill(source, "break-magic")
    && roll("soul.break-magic", soulPointsChanceBps(SOUL_SKILL.breakChanceBps, points?.strength, source.level))) {
    debuff({ kind: "status", statusId: "soulBreakMagic", remainingRounds: SOUL_SKILL.breakMagicRounds,
      amountBps: SOUL_SKILL.breakDefenseBps }, "break-magic");
  }
  if (primaryAttack && request.isPrimaryTarget !== false && request.damageKind === "magic" && hasSoulSkill(source, "break-shield")
    && roll("soul.break-shield", soulPointsChanceBps(SOUL_SKILL.breakChanceBps, points?.intellect, source.level))) {
    debuff({ kind: "status", statusId: "soulBreakShield", remainingRounds: SOUL_SKILL.breakShieldRounds,
      amountBps: SOUL_SKILL.breakDefenseBps }, "break-shield");
  }
  if (actualHealthDamage > 0) {
    if (hasSoulSkill(source, "overawe") && (tamingOf(target)?.skillIds.length ?? 0) > 0
      && roll("soul.overawe", SOUL_SKILL.suppressChanceBps)) {
      debuff({ kind: "status", statusId: "tamingLocked", remainingRounds: SOUL_SKILL.suppressRounds }, "overawe");
    }
    if (hasSoulSkill(source, "soul-lock") && target.toState().skillIds?.some(id => id.startsWith("soul-")) === true
      && roll("soul.soul-lock", SOUL_SKILL.suppressChanceBps)) {
      debuff({ kind: "status", statusId: "soulLocked", remainingRounds: SOUL_SKILL.suppressRounds }, "soul-lock");
    }
    const weakenRounds = SOUL_SKILL.weakenRounds + (acted ? 1 : 0);
    const weakenBps = soulPointsChanceBps(SOUL_SKILL.weakenMaxChanceBps, higherPoints(points), source.level);
    if (target.kind === "summon" && (hasSoulSkill(source, "spirit-slash") || hasSoulSkill(source, "force-break"))) {
      const stats = target.effectiveStats();
      const spirit = stats.spiritualPower ?? stats.magicAttack;
      if (hasSoulSkill(source, "spirit-slash")
        && actualHealthDamage * BASIS_POINTS > spirit * SOUL_SKILL.spiritSlashThresholdBps && roll("soul.spirit-slash", weakenBps)) {
        debuff({ kind: "status", statusId: "soulSpiritSlash", remainingRounds: weakenRounds,
          amountBps: SOUL_SKILL.weakenBps }, "spirit-slash");
      }
      if (hasSoulSkill(source, "force-break")
        && actualHealthDamage * BASIS_POINTS > stats.physicalAttack * SOUL_SKILL.forceBreakThresholdBps && roll("soul.force-break", weakenBps)) {
        debuff({ kind: "status", statusId: "soulForceBreak", remainingRounds: weakenRounds,
          amountBps: SOUL_SKILL.weakenBps }, "force-break");
      }
    }
  }
}

export function applySoulStealOnHit(
  battle: Battle, collector: EventCollector, request: DamageRequest, source: BattleUnit, target: BattleUnit, random: RandomSource,
): void {
  const actionId = request.actionId;
  if (actionId === undefined || request.trigger !== undefined || request.damageKind !== "magic" || request.isPrimaryTarget === false
    || source.side === target.side || source.kind !== "summon" || !source.isActive() || !target.isActive()
    || !hasSoulSkill(source, "steal-spirit") || source.soulBattle.stealRound === battle.round) return;
  const candidates = target.statuses.filter(status => statusIsPositive(status) && statusIsDispellable(status)
    && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "soul.steal-spirit",
      SOUL_SKILL.stealSpiritChanceBps, request.hitIndex));
  if (candidates.length === 0) return;
  const index = candidates.length === 1 ? 0 : Math.floor(readRoll(random, {
    round: battle.round, actionId, sourceId: source.id, targetId: target.id, checkId: "soul.steal-spirit-pick", hitIndex: request.hitIndex,
  }) * candidates.length / BASIS_POINTS);
  const buff = candidates[index]!;
  target.removeStatusInstance(buff);
  collector.emit({ type: "StatusRemoved", removalReason: "dispel", actionId, sourceId: source.id, targetId: target.id,
    statusId: buff.statusId, statusSourceId: buff.sourceId, sourceSkillId: buff.sourceSkillId });
  source.soulBattle.stealRound = battle.round;
  if (source.hasStatus("buffBlocked")) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId: target.id, targetId: source.id,
      statusId: buff.statusId, reason: "buff-blocked" });
    return;
  }
  source.applyStatusInstance({ ...buff, sourceId: source.id });
  collector.emit({ type: "StatusApplied", actionId, sourceId: source.id, targetId: source.id, statusId: buff.statusId,
    sourceSkillId: buff.sourceSkillId, remainingRounds: buff.remainingRounds });
}
