import { BASIS_POINTS } from "./rules";
import { traitSpecialtySkillRageCostMultiplierBps, type NativeTraitEffects } from "./native-character-traits";
import type { AbilityDefinition, StatusInstance } from "./types";

/** Client text 03584 only says rage_phoenix_return costs more rage with each use in the battle and gives no increment (unconfirmed); WEGO setting: +20 per previous use. */
export const PHOENIX_RETURN_RAGE_INCREMENT = 20;

/**
 * Built-in per-skill cooldown, in rounds, for rage-locked system monsters (rage always full, rage skills cost nothing).
 * It counts from the round the skill is used; during the cooldown the same skill cannot be used again, and skills do not affect
 * each other (WEGO setting, provisionally four rounds). Applies to all system monsters by default; a unit flagged
 * `rageSkillCooldownFree` is exempt and may use rage skills every round.
 */
export const MONSTER_RAGE_SKILL_COOLDOWN_ROUNDS = 4;

/** Unseal rage skills (rage skills with a cleanse effect: qingxin, jingxin and their group versions) are exempt from the built-in cooldown (WEGO setting). */
export function rageSkillHasCooldown(ability: AbilityDefinition): boolean {
  const hasCleanse = (effect: AbilityDefinition["effect"]): boolean => effect !== undefined
    && (effect.kind === "cleanse" || effect.kind === "sequence" && effect.effects.some(hasCleanse));
  return ability.tags.includes("rage") && !hasCleanse(ability.effect);
}

export function abilityWithPhoenixReturnRage(
  ability: AbilityDefinition,
  previousUses: number,
): AbilityDefinition {
  if (ability.id !== "rage_phoenix_return" || previousUses <= 0) return ability;
  return {
    ...ability,
    rageCost: (ability.rageCost ?? 0) + Math.floor(previousUses) * PHOENIX_RETURN_RAGE_INCREMENT,
  };
}

export interface RageCostContext {
  readonly statuses: readonly StatusInstance[];
  readonly rageCostMultiplierBps?: number;
  /** The caster's character traits; their discount on specific group divine skills multiplies with the equipment discount. */
  readonly traitEffects?: NativeTraitEffects;
}

/** Effective rage cost of a divine skill, shared by the hint layer and the authoritative resolver. */
export function effectiveRageCost(
  ability: Pick<AbilityDefinition, "id" | "rageCost" | "divineSkill">,
  context: RageCostContext,
): number {
  const rawRageCost = Math.max(0, ability.rageCost ?? 0);
  if (rawRageCost === 0) {
    return 0;
  }

  const rageDiscount = ability.divineSkill
    ? context.statuses.find((status): status is Extract<StatusInstance, { statusId: "setRageDiscount" }> => (
        status.statusId === "setRageDiscount"
      ))
    : undefined;
  // How the first-use requirement relates to the actual charge is unconfirmed, so the first-use multiplier is kept for now;
  // after the first use, the native base cost reduction applies.
  const baseRageCost = Math.max(0, rawRageCost - (rageDiscount?.used ? rageDiscount.baseCostReduction : 0));
  const setDiscountMultiplierBps = rageDiscount === undefined || rageDiscount.used
    ? BASIS_POINTS
    : BASIS_POINTS - rageDiscount.discountBps;
  const equipmentRageCostMultiplierBps = context.rageCostMultiplierBps ?? BASIS_POINTS;
  const traitRageCostMultiplierBps = context.traitEffects === undefined
    ? BASIS_POINTS : traitSpecialtySkillRageCostMultiplierBps(context.traitEffects, ability.id);
  // Round up once, after all multipliers are applied.
  return Math.ceil(
    baseRageCost
      * setDiscountMultiplierBps / BASIS_POINTS
      * equipmentRageCostMultiplierBps / BASIS_POINTS
      * traitRageCostMultiplierBps / BASIS_POINTS
      * resourceTaxMultiplierBps(context.statuses) / BASIS_POINTS,
  );
}

/** moyin shexin (rageTaxed): one multiplier shared by rage and MP costs; with several, the highest applies. */
export function resourceTaxMultiplierBps(statuses: readonly StatusInstance[]): number {
  return statuses.reduce(
    (multiplier, status) => status.statusId === "rageTaxed"
      ? Math.max(multiplier, status.multiplierBps)
      : status.statusId === "poison" && status.poisonKind === "animal" ? Math.max(multiplier, 15_000) : multiplier,
    BASIS_POINTS,
  );
}

/** Effective MP cost under moyin shexin: apply the multiplier, then round up. */
export function effectiveMpCost(baseMpCost: number, statuses: readonly StatusInstance[]): number {
  return Math.ceil(baseMpCost * resourceTaxMultiplierBps(statuses) / BASIS_POINTS);
}
