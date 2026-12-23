import { canSelectEnemy } from "./targets";
import { Battle } from "../battle";
import { SUMMON_SKILL, summonSkillTier } from "../summon-skills";
import { evaluateStarTalentSupport, isPutuoRadiance, isPutuoSpirit } from "../star-talent-support";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { PoisonKind, AbilityEffect, AbilityId, BaseStats, DamageKind, SpellElement, StatusInstance, UnitId } from "../types";
import { applyDamage } from "./damage";
import { healingReceivedBpsOf, withHealingReceived } from "./healing";
import { type DamageRequest, type EventCollector, type RandomSource, clamp, oppositeSide, readRoll } from "./shared";
import { hasNativeStarTalent } from "./star-talent-physical";
import { hasSupportStarTalentSkill } from "./star-talent-support";
import { applyStatus, emitStatusRemovals } from "./status";

export function applyPoisonDetonation(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  random: RandomSource,
  rules: CombatRulesConfig,
  effect?: Extract<AbilityEffect, { kind: "poisonDetonate" }>,
): void {
  const poisons = target.statuses.filter(
    (status): status is Extract<StatusInstance, { statusId: "poison" }> => status.statusId === "poison",
  );
  const poison = poisons.find((status) => status.poisonKind === "magic") ?? poisons[0];
  if (!poison) {
    return;
  }
  // Lure Poison: resolves the poison damage of the remaining rounds (at most maximumRounds), capped at target level x coefficient, then clears that poison.
  const rounds = effect?.maximumRounds === undefined ? 1 : Math.max(1, Math.min(effect.maximumRounds, poison.remainingRounds));
  const total = poisonTickDamage(poison, target) * rounds;
  const capped = effect?.capPerTargetLevel === undefined ? total : Math.min(total, target.level * effect.capPerTargetLevel);

  // Ambush (anxi) Chixiao III: Lure Poison adds 20% of own attack, not subject to the cap.
  const source = battle.findUnit(sourceId);
  const lureBonus = effect?.capPerTargetLevel !== undefined && source !== undefined && hasNativeStarTalent(source, 8889)
    ? Math.floor(source.effectiveStats().physicalAttack / 5) : 0;
  applyDamage(battle, collector, {
    actionId,
    sourceId,
    targetId: target.id,
    damageKind: "poison",
    basePower: capped + lureBonus,
    trigger: "poison-detonation",
  }, random, rules);
  if (effect?.maximumRounds !== undefined) {
    emitStatusRemovals(collector, actionId, sourceId, target.id, target.removeStatuses(status => status.statusId === "poison"
      && status.sourceId === poison.sourceId && status.poisonKind === poison.poisonKind, 1));
  }
}

export function applyEnergyDisruption(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  effect: Extract<AbilityEffect, { kind: "energyDisruption" }>,
  targetAbilityId: AbilityId,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const targetState = target.toState();
  const standardAbility = targetAbilityId === "basicAttack"
    || targetAbilityId === "defend";
  const hasTargetAbility = targetState.kind === "hero" || targetState.kind === "summon"
    || targetState.kind === "nascent-spirit"
    ? targetState.abilityIds?.includes(targetAbilityId) ?? false
    : false;
  if (!standardAbility && !hasTargetAbility) {
    return;
  }

  const probabilityBps = clamp(effect.chanceBps ?? 9_500, 0, BASIS_POINTS);
  const rollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId,
    targetId: target.id,
    checkId: "sect-status",
  });
  const success = rollBps < probabilityBps;
  collector.emit({
    type: "ChanceRolled",
    actionId,
    sourceId,
    targetId: target.id,
    checkId: "sect-status",
    probabilityBps,
    rollBps,
    success,
  });
  if (!success) {
    return;
  }

  const energyBefore = target.energyOf(targetAbilityId);
  const energyChange = target.spendEnergy(targetAbilityId, Math.max(0, effect.energyAmount));
  if (energyChange.after !== energyBefore) {
    collector.emit({
      type: "EnergyDrained",
      actionId,
      sourceId,
      targetId: target.id,
      abilityId: targetAbilityId,
      amount: energyBefore - energyChange.after,
      energyBefore,
      energyAfter: energyChange.after,
    });
  }

  applyStatus(
    battle,
    collector,
    actionId,
    sourceId,
    target,
    {
      kind: "status",
      statusId: "energyBlocked",
      remainingRounds: Math.max(1, effect.remainingRounds),
      abilityId: targetAbilityId,
      // energyDisruption is currently used only by Guiying Chanshen of Youming Difu; it must also block
      // every rage gain, and rageSuppressed must not be reused as the rage block status.
      blocksRage: true,
    },
    random,
    rules,
  );
}

export function applySummonDefeatFollowUp(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  defeatedTarget: BattleUnit,
  followUp: Extract<AbilityEffect, { kind: "damage" }>['followUpOnDefeat'] & object,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const source = battle.getUnit(sourceId);
  const followUpTarget = battle.unitsOn(oppositeSide(source.side))
    .filter((unit) => unit.kind === "summon" && canSelectEnemy(source, unit))
    .sort((left, right) => left.id.localeCompare(right.id))[0];
  if (!followUpTarget) {
    return;
  }

  const probabilityBps = clamp(followUp.chanceBps, 0, BASIS_POINTS);
  const rollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId,
    targetId: defeatedTarget.id,
    checkId: "summon-defeat-follow-up",
    damageKind: followUp.damageKind,
  });
  collector.emit({
    type: "ChanceRolled",
    actionId,
    sourceId,
    targetId: defeatedTarget.id,
    checkId: "summon-defeat-follow-up",
    probabilityBps,
    rollBps,
    success: rollBps < probabilityBps,
  });
  if (rollBps >= probabilityBps) {
    return;
  }

  applyDamage(battle, collector, {
    actionId,
    sourceId,
    targetId: followUpTarget.id,
    damageKind: followUp.damageKind,
    basePower: followUp.basePower,
    damageTags: followUp.damageTags,
    defenseIgnoreBps: followUp.defenseIgnoreBps,
  }, random, rules);
}

const ELEMENT_ABSORB_STAT = {
  water: "waterAbsorbChanceBps",
  fire: "fireAbsorbChanceBps",
  thunder: "thunderAbsorbChanceBps",
  earth: "earthAbsorbChanceBps",
} as const satisfies Record<Exclude<SpellElement, "wood">, keyof BaseStats>;

/** Cap of HP restored after absorption: target level x 3. */
const ELEMENT_ABSORB_HEAL_PER_LEVEL = 3;

/**
 * Four-element spell absorption (the reference game's "advanced X-element absorption"): rolled once by the target's absorption chance for that element;
 * on trigger it absorbs all damage of this hit and restores own HP up to level x 3. Returns the amount absorbed.
 */
export function absorbSpellElement(
  battle: Battle,
  collector: EventCollector,
  request: DamageRequest,
  target: BattleUnit,
  amount: number,
  random: RandomSource,
): number {
  if (request.bypassMagicMitigation
    || (request.damageKind !== "magic" && request.damageKind !== "direct")
    || request.element === undefined || request.element === "wood" || amount <= 0
    // Clear Mirror (clearMirror): spells cast by the holder cannot be absorbed.
    || battle.findUnit(request.sourceId)?.hasStatus("clearMirror") === true) {
    return 0;
  }
  const targetHasSpirit = target.statuses.some(isPutuoSpirit);
  const auraBonusBps = Math.max(0, ...battle.unitsOn(target.side).filter(unit => !unit.isExited()).map(unit =>
    evaluateStarTalentSupport({ actor: unit.toState(), target: target.toState(), abilityId: "",
      targetHasSpirit }).stats.magicAbsorbChanceBonusBps));
  const attacker = battle.findUnit(request.sourceId);
  const auraPenaltyBps = Math.max(0, ...(attacker?.statuses ?? []).map(status => {
    if (!isPutuoRadiance(status)) return 0;
    const caster = battle.findUnit(status.sourceId);
    return caster ? evaluateStarTalentSupport({ actor: caster.toState(), target: attacker?.toState(), abilityId: "",
      targetHasSpiritGlowFromActor: true }).stats.magicAbsorbChancePenaltyBps : 0;
  }));
  const stat = ELEMENT_ABSORB_STAT[request.element];
  const panelBps = target.effectiveStats()[stat] ?? 0;
  const superAbsorb = target.hasSummonSkill(`mhxy-super-${request.element}-absorption`);
  const probabilityBps = superAbsorb ? BASIS_POINTS : clamp(panelBps + auraBonusBps - auraPenaltyBps, 0, BASIS_POINTS);
  if (probabilityBps === 0) {
    return 0;
  }
  const rollBps = readRoll(random, {
    round: battle.round,
    actionId: request.actionId,
    sourceId: request.sourceId,
    targetId: target.id,
    checkId: "element-absorb",
    damageKind: request.damageKind,
    hitIndex: request.hitIndex,
  });
  const success = rollBps < probabilityBps;
  collector.emit({
    type: "ChanceRolled",
    actionId: request.actionId ?? "round-end",
    sourceId: request.sourceId,
    targetId: target.id,
    checkId: "element-absorb",
    probabilityBps,
    rollBps,
    success,
  });
  if (!success) {
    return 0;
  }
  const absorbed = amount;
  // Absorption healing scales with the target's healing received, but ignores healing block and restores HP directly.
  // Cien Biyou III (level 0 page): raises the absorption restore cap of all allied units to level x 10.
  const cap = target.level * (battle.unitsOn(target.side).some(unit => !unit.isExited() && hasSupportStarTalentSkill(unit, 11510))
    ? 10 : ELEMENT_ABSORB_HEAL_PER_LEVEL);
  const healing = superAbsorb ? target.applyHeal(amount, true) : target.applyHeal(Math.min(cap, withHealingReceived(
    Math.min(amount, cap), healingReceivedBpsOf(target),
  )), true);
  const family = `${request.element}-absorption`;
  const tier = summonSkillTier(target, family);
  const absorbSources: string[] = [];
  if (superAbsorb) absorbSources.push(`mhxy-super-${family}`);
  else if (panelBps > 0 && tier) {
    const skill = tier === 2 ? `advanced-${family}` : family;
    absorbSources.push(target.kind === "hero" ? `变身卡·${skill}` : skill);
  }
  if (!superAbsorb && panelBps > (tier ? SUMMON_SKILL.elementAbsorbChanceBps : 0)) {
    absorbSources.push(target.kind === "summon" ? "召唤兽面板" : "面板");
  }
  if (!superAbsorb && auraBonusBps) absorbSources.push("普陀星穹增益");
  if (!superAbsorb && auraPenaltyBps) absorbSources.push("普陀星穹抑制");
  collector.emit({
    type: "DamageAbsorbed",
    trigger: request.trigger,
    abilityId: request.abilityId,
    hitIndex: request.hitIndex,
    healed: healing ? healing.hpAfter - healing.hpBefore : 0,
    absorbSources,
    ...(request.actionId === undefined ? {} : { actionId: request.actionId }),
    sourceId: request.sourceId,
    targetId: target.id,
    element: request.element,
    amount: absorbed,
    hpBefore: healing?.hpBefore ?? target.hp,
    hpAfter: healing?.hpAfter ?? target.hp,
  });
  return absorbed;
}

/** MP damage: only reduces target MP, not returned to the caster; the event reuses ManaDrained. */
export function applyManaDamage(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  amount: number,
): void {
  if (!target.isActive() || amount <= 0) {
    return;
  }
  const manaChange = target.spendMp(amount);
  const actualAmount = manaChange.before - manaChange.after;
  if (actualAmount <= 0) {
    return;
  }
  collector.emit({
    type: "ManaDrained",
    actionId,
    sourceId,
    targetId: target.id,
    amount: actualAmount,
    mpBefore: manaChange.before,
    mpAfter: manaChange.after,
  });
}

/** Damage per poison tick = per-stack damage x stack count. */
export function poisonTickDamage(poison: Extract<StatusInstance, { statusId: "poison" }>, target: BattleUnit): number {
  const damage = poison.damage * (poison.stacks ?? 1);
  return summonSkillTier(target, "sturdiness") > 0 ? Math.floor(damage * 1.3) : damage;
}

/** Poison kind is decided by the poisoner's source: Mowang mountain magic poison, Tianmo plant poison, Pansi ridge animal poison, Youming Difu Shixin Gu, otherwise summon poison. */
export function poisonKindOf(source: BattleUnit | undefined): PoisonKind {
  switch (source?.toState().sectId) {
    case "mowang_shan": return "magic";
    case "tianmo_li": return "plant";
    case "pansi_ling": return "animal";
    case "youming_difu": return "gu";
    default: return "summon";
  }
}

/**
 * Post-hit effect of Death Tether on the Mingwang path.
 *
 * The original description only confirms on-hit triggering and a higher chance at low HP; the random debuff list and amounts are not published.
 * WEGO setting: base 30% (60% below 30% HP), one random debuff among attack, defense, speed and hit,
 * lasting 2 rounds, with a uniform 10% stat debuff amount. The old fearOnFirstHit is not reused.
 */
export function applyNativeDeathTetherAfterHit(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  protector: BattleUnit,
  attacker: BattleUnit,
  damageKind: DamageKind,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const tether = protector.statuses.find((status): status is Extract<StatusInstance, { statusId: "deathTether" }> => (
    status.statusId === "deathTether" && status.nativeCurse === true
  ));
  if (tether === undefined || !protector.isActive() || !attacker.isActive() || protector.side === attacker.side) return;

  const probabilityBps = attacker.hp * BASIS_POINTS < attacker.baseStats.maxHp * 3_000 ? 6_000 : 3_000;
  const rollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId: protector.id,
    targetId: attacker.id,
    checkId: "sect-status",
    damageKind,
  });
  const success = rollBps < probabilityBps;
  collector.emit({
    type: "ChanceRolled",
    actionId,
    sourceId: protector.id,
    targetId: attacker.id,
    checkId: "sect-status",
    probabilityBps,
    rollBps,
    success,
  });
  if (!success) return;

  const negativeStatusIds = ["attackDown", "defenseDown", "speedDown", "accuracyDown"] as const;
  const pickRollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId: protector.id,
    targetId: attacker.id,
    checkId: "sect-secondary-status",
    damageKind,
  });
  const negativeStatusId = negativeStatusIds[Math.min(
    negativeStatusIds.length - 1,
    Math.floor(pickRollBps * negativeStatusIds.length / BASIS_POINTS),
  )]!;
  const remainingRounds = 2;
  const amountBps = 1_000;
  const effect: Extract<AbilityEffect, { kind: "status" }> = negativeStatusId === "attackDown"
    ? {
        kind: "status",
        statusId: "attackDown",
        remainingRounds,
        amount: 0,
        amountBps,
        attackScope: "both",
      }
    : negativeStatusId === "defenseDown"
      ? {
          kind: "status",
          statusId: "defenseDown",
          remainingRounds,
          amount: 0,
          amountBps,
          defenseScope: "both",
        }
      : negativeStatusId === "speedDown"
        ? {
            kind: "status",
            statusId: "speedDown",
            remainingRounds,
            amount: Math.max(1, Math.floor(attacker.effectiveStats().speed * amountBps / BASIS_POINTS)),
          }
        : {
            kind: "status",
            statusId: "accuracyDown",
            remainingRounds,
            amountBps,
          };
  applyStatus(
    battle,
    collector,
    actionId,
    protector.id,
    attacker,
    effect,
    random,
    rules,
    undefined,
    tether.sourceSkillId,
  );
}
