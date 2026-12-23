import { unavailableNative } from "./native-moves";
import { getSetAbilityId, getSetEnergyCost } from "./sets";
import { starTalentEnergyCost } from "./star-talents";
import { guiguCastsFree, isGuiguSpell } from "./star-talent-guigu";
import { evaluateStarTalentPhysical, shadowFlashEnergyCost } from "./star-talent-physical";
import { abilityWithSupportStarRage } from "./star-talent-support";
import { sealStarRageCost, soulTurningEnergyCost, xiuxinManaCost } from "./star-talent-seal";
import { equipmentPassiveRuntime } from "./equipment-passives";
import { abilityWithPhoenixReturnRage, effectiveMpCost, effectiveRageCost } from "./rage-cost";
import { nativeTraitEffects } from "./native-character-traits";
import { BASIS_POINTS } from "./rules";
import { summonManaCost } from "./summon-skills";
import { hasStarMoonHpBypass, meetsAbilitySkillLevel } from "./skill-level";
import type { AbilityDefinition, BattleState, StatusInstance, UnitState } from "./types";

/** Yuezhou chengfeng: not deducted when energy is sufficient; when the caster has learned qinghui chixiao 1 (level-120 page), a cooling-down skill short of energy can also be used directly. */
export function moonWindEnergyCost(statuses: readonly StatusInstance[], cost: number, energy: number): number {
  return statuses.some(status => status.statusId === "lingyueMoonWind" && (status.ignoresCooldown === true || energy >= cost)) ? 0 : cost;
}

export function abilityEnergyCost(unit: UnitState, ability: AbilityDefinition, state?: BattleState): number {
  const cost = baseEnergyCost(unit, ability, state);
  return ability.id.startsWith("set_") || (ability.nativeSkillId ?? 0) >= 29_000 ? cost
    : moonWindEnergyCost(unit.statuses, cost, unit.skillEnergy?.[ability.id] ?? 0);
}

function baseEnergyCost(unit: UnitState, ability: AbilityDefinition, state?: BattleState): number {
  if (ability.nativeSkillId === 1712 && unit.statuses.some(s => s.statusId === "guiguStarChart")) return 0;
  if (isGuiguSpell(ability) && guiguCastsFree(unit)) return 0;
  if (ability.id.startsWith("set_")) return getSetEnergyCost(unit.setLoadout) ?? 0;
  const base = starTalentEnergyCost(ability.id, unit.starTalentIds) ?? ability.energyCost ?? 0;
  if (ability.id === "soul_tianmo_li_shadow-flash" && state) return shadowFlashEnergyCost(base, unit, Object.values(state.units));
  return ability.id === "soul_pansi_ling_soul-turning" && state
    ? soulTurningEnergyCost(base, unit.side, Object.values(state.units)) : base;
}

/**
 * Skill availability at command time: only asks "would the resolver skip this skill outright if chosen now".
 *
 * The resolver remains authoritative; this is the same resource gate for command producers (enemy AI, auto
 * battle, UI). Previously each side wrote half, so the AI picked 50-rage skills and auto battle idled for the
 * rest of the battle after running out of mana.
 */
export function canPayAbilityCost(unit: UnitState, ability: AbilityDefinition, state?: BattleState): boolean {
  if (state && unavailableNative(unit, ability, state.round, state.time?.isNight ?? false, state.mode)) return false;
  if (!meetsAbilitySkillLevel(ability, unit)) return false;
  if ((unit.rageSkillCooldowns?.[ability.id] ?? 0) > 0) return false;
  const manaCost = summonManaCost({ level: unit.level ?? 0, hasSummonSkill: id => unit.skillIds?.includes(id) ?? false }, ability);
  // System units with locked mana count as having infinite mana: cost checks always pass regardless of current MP.
  if (unit.mpLocked !== true && effectiveMpCost(manaCost, unit.statuses) > unit.mp) {
    return false;
  }
  const setAbility = ability.id.startsWith("set_");
  const energyCost = abilityEnergyCost(unit, ability, state);
  if (energyCost > (setAbility ? unit.setEnergy ?? 0 : unit.skillEnergy?.[ability.id] ?? 0)) {
    return false;
  }
  const rageCost = sealStarRageCost(unit, ability, effectiveRageCost(abilityWithPhoenixReturnRage(state ? abilityWithSupportStarRage(unit, ability, state.round) : ability, state?.phoenixReturnUses?.[unit.id] ?? 0), {
    statuses: unit.statuses,
    rageCostMultiplierBps: unit.kind === "hero"
      ? equipmentPassiveRuntime(unit.equipmentPassiveIds).rageCostMultiplierBps
      : undefined,
    traitEffects: unit.kind === "hero" ? nativeTraitEffects(unit.characterId, unit.characterTier) : undefined,
  }));
  // Wuzhuang qiankun xiuxin: when rage is short, mana can substitute once per battle.
  if (rageCost > (unit.rage ?? 0) && xiuxinManaCost(unit, ability, rageCost, effectiveMpCost(manaCost, unit.statuses)) === 0) {
    return false;
  }
  // Jianyi qingming relaxes chuanyun zhan's HP limit.
  const minimumHpBps = ability.minimumHpBps === undefined ? undefined
    : evaluateStarTalentPhysical({ actor: unit, abilityId: ability.id, ability, isMonsterBattle: state?.mode === "pve" }).ability.minimumHpBpsOverride
      ?? ability.minimumHpBps;
  if (
    minimumHpBps !== undefined
    && !hasStarMoonHpBypass(ability, unit.statuses)
    && unit.hp * BASIS_POINTS < unit.baseStats.maxHp * Math.max(0, minimumHpBps)
  ) {
    return false;
  }
  if (ability.maximumHpBps !== undefined
    && unit.hp * BASIS_POINTS > unit.baseStats.maxHp * ability.maximumHpBps) return false;
  // A set active skill can only be commanded when the current set actually provides it.
  if (ability.id.startsWith("set_") && getSetAbilityId(unit.setLoadout) !== ability.id) {
    return false;
  }
  return true;
}
