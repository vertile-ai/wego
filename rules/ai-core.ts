import { sealedForAction } from "./unit";
import { unitSkillLevel } from "./skill-level";
import { fixedDamageSkillTerm, multiHitCount, strikeScale, type StrikeScale } from "./rules";
import { BALANCE_REFERENCE_LEVEL } from "./world/experience-curve";
import { mhxyAbilityIds } from "./mhxy-summon-skills";
import type { AbilityDefinition, AbilityEffect, SideId, UnitState } from "./types";

/**
 * Skill choice shared by player auto-battle and system enemies: status limits, effect expansion and rough power.
 * This only judges "can it be used, roughly how strong" on the current snapshot; the resolver stays authoritative.
 */

/** Matches the authoritative resolver's action limits: orders that cannot be chosen under sleep, fear, rest, seal and similar statuses. */
export function canChoose(actor: UnitState, ability: AbilityDefinition): boolean {
  if (mhxyAbilityIds.includes(ability.id)) return false;
  if (actor.statuses.some((status) => status.statusId === "lightSleep")) return false;
  if (sealedForAction(actor.statuses, ability)) return false;
  if (actor.statuses.some((status) => status.statusId === "feared")) {
    return ability.id === "defend";
  }
  if (actor.statuses.some((status) => status.statusId === "resting")
    && ability.id !== "useItem") return false;
  // Fatigue matches the action limits of the resolver's `BattleUnit` (rules/unit.ts): summon and summon nascent spirit are always allowed;
  // fatigue from Feiji (allowDefensiveCommands) still allows defend and protect; items are allowed unless the fatigue says allowItems: false.
  const fatigues = actor.statuses.filter((status) => status.statusId === "fatigued");
  if (fatigues.length > 0
    && !["callSummon", "callNascentSpirit"].includes(ability.id)
    && !((ability.id === "defend" || ability.id === "protect") && fatigues.some((status) => status.allowDefensiveCommands === true))
    && !(ability.id === "useItem" && !fatigues.some((status) => status.allowItems === false))) return false;
  if (actor.statuses.some((status) => status.statusId === "skillLocked")
    && !["basicAttack", "defend", "useItem"].includes(ability.id)) return false;
  if (actor.statuses.some((status) => status.statusId === "exorcismTower")
    && !["basicAttack", "defend", "useItem"].includes(ability.id)) return false;
  if (ability.requiresStatus && !ability.prepareIfMissingStatus && ability.missingStatusFallbackAbilityId === undefined
    && !actor.statuses.some((status) => status.statusId === ability.requiresStatus)) return false;
  if (actor.statuses.some((status) => status.statusId === "energyBlocked" && status.abilityId === ability.id)) return false;
  return true;
}

export function activeOwnerPet(units: UnitState[], ownerId: string): UnitState | undefined {
  return units.find(pet => pet.kind === "summon" && pet.summonOwnerId === ownerId && pet.collectionSummonId
    && !pet.cloneSourceId && pet.condition === "active");
}

// Use visible casualties, never hidden enemy HP or a fixed round number.
export function summonExceptions(units: UnitState[], side: SideId) {
  const heroes = units.filter(u => u.side === side && u.kind === "hero");
  const foes = units.filter(u => u.side !== side && u.kind !== "system" && u.condition === "active");
  return {
    rescue: heroes.filter(u => u.condition === "active").length <= 2 && heroes.some(u => u.condition === "downed"),
    finish: foes.length === 1,
  };
}

export function flattenEffects(effect: AbilityEffect | undefined): AbilityEffect[] {
  if (!effect) return [];
  return effect.kind === "sequence" ? effect.effects.flatMap((child) => flattenEffects(child)) : [effect];
}

export const DAMAGE_EFFECT_KINDS = ["damage", "multiDamage", "twoStageDamage", "fixedDamage", "drain", "poisonDetonate"];

export function isDamaging(ability: AbilityDefinition): boolean {
  return flattenEffects(ability.effect).some((effect) => DAMAGE_EFFECT_KINDS.includes(effect.kind));
}

/** Use the same hit count and strike order for combat previews as for resolution. */
export function estimateStrikes(
  actor: UnitState, ability: AbilityDefinition, effect: Extract<AbilityEffect, { kind: "multiDamage" }>,
  hit: (kind: "physical" | "magic", power: number, strike?: StrikeScale) => number, pvp = false,
): number {
  const count = multiHitCount(effect, unitSkillLevel(actor, ability.id));
  const rounds = pvp ? actor.statuses.find(status => status.statusId === "beastForm")?.remainingRounds : 0;
  let total = 0;
  for (let i = 0; i < count; i++) total += hit(effect.damageKind, effect.basePower, strikeScale(effect, i, rounds));
  return total;
}

/** Only used to rank skill priority, so estimating with max-level skill entries is enough. */
export function estimatedPower(effect: AbilityEffect | undefined): number {
  return flattenEffects(effect).reduce((sum, part) => {
    if (part.kind === "damage") return sum + part.basePower;
    if (part.kind === "multiDamage") return sum + part.basePower * part.hits;
    if (part.kind === "twoStageDamage") return sum + part.firstBasePower + part.secondBasePower;
    if (part.kind === "fixedDamage" && part.resource !== "mp") return sum + fixedDamageSkillTerm(part, BALANCE_REFERENCE_LEVEL);
    return sum;
  }, 0);
}

export function healthRatio(unit: UnitState): number {
  return unit.baseStats.maxHp > 0 ? unit.hp / unit.baseStats.maxHp : 1;
}

export function oppositeSide(side: SideId): SideId {
  return side === "ours" ? "enemy" : "ours";
}

export type DamageKind = "physical" | "magic";

/**
 * Damage type the skill deals: first the damageKind written on its damage effects (special skills such as Wushuang Lianji have no physical or spell tag), counted only if all agree;
 * otherwise judged by whether it carries only the physical tag or only the spell tag. Mixed and fixed damage ignore physical and spell immunity, so return undefined.
 */
export function abilityDamageKind(ability: AbilityDefinition): DamageKind | undefined {
  const kinds = new Set(flattenEffects(ability.effect).flatMap((effect) => {
    if (!DAMAGE_EFFECT_KINDS.includes(effect.kind)) return [];
    // Side effects such as draining MP or rage do not reduce HP and do not decide the damage type (Pomo Zhan = physical damage + MP drain, counted as physical).
    if (effect.kind === "drain" && effect.resource !== "hp") return [];
    const kind = "damageKind" in effect ? effect.damageKind : undefined;
    return kind === "physical" || kind === "magic" ? [kind] : ["other"];
  }));
  if (kinds.size === 1 && !kinds.has("other")) return [...kinds][0] as DamageKind;
  if (kinds.size > 0 && !(kinds.size === 1 && kinds.has("other"))) return undefined;
  if (ability.tags.includes("physical") && !ability.tags.includes("spell")) return "physical";
  if (ability.tags.includes("spell") && !ability.tags.includes("physical")) return "magic";
  return undefined;
}

/**
 * Can this unit block this damage type right now: matches the resolver's immunity checks.
 * Physical: tower-mechanic physical immunity, physical-immunity status (count-based immunity such as Dushi breaks after a few hits and does not count).
 * Spell: tower-mechanic spell immunity, spell-immunity statuses (Kongchan, spell shield; both block enemy hits), Jinghua Yuan reflection.
 */
export function immuneTo(unit: UnitState, kind: DamageKind): boolean {
  if (kind === "physical") {
    return unit.towerMechanics?.includes("physical-immune") === true
      || unit.statuses.some((status) => status.statusId === "physicalImmune" && status.hitsRemaining === undefined);
  }
  return unit.towerMechanics?.includes("magic-immune") === true
    || unit.statuses.some((status) => status.statusId === "magicImmune" || status.statusId === "mirrorFlower");
}

/** Damage types this summon's own damage skills can deal (excluding normal attack). */
export function petDamageKinds(unit: UnitState, getAbilityById: (id: string) => AbilityDefinition | undefined): Set<DamageKind> {
  const ids = unit.kind === "summon" ? unit.abilityIds ?? [] : [];
  const kinds = new Set<DamageKind>();
  for (const id of ids) {
    const ability = getAbilityById(id);
    if (!ability || ability.id === "basicAttack" || !isDamaging(ability)) continue;
    const kind = abilityDamageKind(ability);
    if (kind) kinds.add(kind);
  }
  return kinds;
}

/**
 * Silingjue ignores spell damage reduction and immunity (spell immunity, Kongchan and Jinghua Yuan do not stop it), matching bypassMagicMitigation in round/effects.ts.
 * When choosing targets it can hit spell-immune units, which other spells cannot hurt, so they are left to it.
 */
export function bypassesMagicImmunity(ability: AbilityDefinition): boolean {
  return ability.id === "rage_four_spirits";
}
