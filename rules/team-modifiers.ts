import { applyFormationStats, getFormation, type FormationEffect } from "./formations";
import { leaderBattleModifiers, type ActiveLeaderTrait, type LeaderBattleKind } from "./leader-traits";
import type { ScenarioHeroLoadout } from "./scenario";
import type { FormationCombatModifiers, SummonUnitState, UnitState } from "./types";

/** Party slots for formation positions 1 to 5, in the same order as the world-side `PARTY_SLOTS`. */
const POSITION_SLOTS = ["seal", "support", "physical-a", "physical-b", "magic"] as const;

export interface TeamLoadoutOptions {
  formationId: string;
  formationSkillLevel?: number;
  trait?: ActiveLeaderTrait;
  battleKind?: LeaderBattleKind;
}

/** Damage modifiers from a position row or the pet row that the resolver reads per unit; the leader trait's dealt and taken damage bonuses are added in. */
export function formationCombatModifiers(effect: FormationEffect, leaderDealtBps = 0, leaderTakenBps = 0): FormationCombatModifiers {
  const modifiers: FormationCombatModifiers = {};
  const dealt = (effect.damageDealtBps ?? 0) + leaderDealtBps;
  const taken = (effect.damageTakenBps ?? 0) + leaderTakenBps;
  if (dealt !== 0) modifiers.damageDealtBps = dealt;
  if (taken !== 0) modifiers.damageTakenBps = taken;
  if (effect.damageDealtRangeBps) modifiers.damageDealtRangeBps = effect.damageDealtRangeBps;
  if (effect.physicalMagicDamageBps) modifiers.physicalMagicDamageBps = effect.physicalMagicDamageBps;
  if (effect.physicalDamageBps) modifiers.physicalDamageBps = effect.physicalDamageBps;
  if (effect.magicDamageBps) modifiers.magicDamageBps = effect.magicDamageBps;
  if (effect.fixedDamageBps) modifiers.fixedDamageBps = effect.fixedDamageBps;
  if (effect.physicalDamageTakenBps) modifiers.physicalDamageTakenBps = effect.physicalDamageTakenBps;
  if (effect.physicalMagicFlatDamage) modifiers.physicalMagicFlatDamage = effect.physicalMagicFlatDamage;
  if (effect.magicDamageRangeBps) modifiers.magicDamageRangeBps = effect.magicDamageRangeBps;
  if (effect.damageTakenRangeBps) modifiers.damageTakenRangeBps = effect.damageTakenRangeBps;
  if (effect.physicalMagicDamageTakenBps) modifiers.physicalMagicDamageTakenBps = effect.physicalMagicDamageTakenBps;
  if (effect.physicalMagicFlatDamageTaken) modifiers.physicalMagicFlatDamageTaken = effect.physicalMagicFlatDamageTaken;
  if (effect.healingReceivedBps) modifiers.skillHealingReceivedBps = effect.healingReceivedBps;
  if (effect.skillDodgeRateBps) modifiers.skillDodgeRateBps = effect.skillDodgeRateBps;
  if (effect.speedRollShiftBps) modifiers.speedRollShiftBps = effect.speedRollShiftBps;
  return modifiers;
}

/**
 * Folds this battle's formation and leader trait into the fielded heroes. Each hero takes the native per-position effect for its slot;
 * summons take the pet row. The leader trait is the same for the whole team, so it does not reveal which position the leader holds.
 */
export function applyTeamLoadout(heroes: ScenarioHeroLoadout[], options: TeamLoadoutOptions): ScenarioHeroLoadout[] {
  const formation = getFormation(options.formationId);
  const leader = leaderBattleModifiers(options.trait, options.battleKind);
  const summon = {
    ...formationCombatModifiers(formation.pet.effect, leader.damageDealtBps, leader.damageTakenBps),
    ...(formation.pet.effect.speedBps ? { speedBps: formation.pet.effect.speedBps } : {}),
  };
  return heroes.map(hero => {
    const position = Math.max(0, POSITION_SLOTS.indexOf(hero.slot as typeof POSITION_SLOTS[number]));
    const effect = formation.positions[position]!.effect;
    return {
      ...hero,
      combatStats: leader.stats(applyFormationStats(hero.combatStats, effect)),
      // Revealing a transformation removes only the card, not the seat or the leader trait.
      ...(hero.transformationBaseStats ? {
        transformationBaseStats: leader.stats(applyFormationStats(hero.transformationBaseStats, effect)),
      } : {}),
      ...(leader.initialRage === 0 ? {} : { initialRage: (hero.initialRage ?? 0) + leader.initialRage }),
      teamModifiers: {
        formationId: formation.id,
        ...(formation.skill ? { formationSkillLevel: options.formationSkillLevel ?? 1 } : {}),
        ...formationCombatModifiers(effect, leader.damageDealtBps, leader.damageTakenBps),
        summon,
      },
    };
  });
}

/** Apply the pet row once to a freshly built starter, replacement or skill summon. */
export function applySummonFormation(unit: SummonUnitState, owner: Pick<UnitState, "teamModifiers">): void {
  const team = owner.teamModifiers;
  if (!team) return;
  const effect = team.summon ?? getFormation(team.formationId).pet.effect;
  unit.teamModifiers = { formationId: team.formationId, ...formationCombatModifiers(effect),
    ...(effect.speedBps ? { speedBeforeFormation: unit.baseStats.speed } : {}) };
  unit.baseStats = applyFormationStats(unit.baseStats, effect);
}
