import type { AbilityDefinition, BaseStats, BattleState, BattleTime, StatusInstance, UnitState } from "./types";
import { getAbility } from "./abilities";
import { DEFAULT_SUMMON_PANEL_FORMULA } from "./summon-rules";
import { abilityMpCost } from "./skill-level";
import type { BattleUnit } from "./unit";
import { hasNascentEnhance } from "./nascent-spirit-traits";
import { SUMMON_SKILL } from "./summon-skill-constants";

export { SUMMON_SKILL };

/**
 * Battle effects of summon skills. Values follow the official pet bestiary text of the reference game (public material,
 * https://htz.duoyi.com/topic/pet/); 2025 changes override older pet tooltips
 * (https://htz.duoyi.com/diy/newcont/2025/dntg/). Unspecified numbers use WEGO values.
 */

const BRAVERY_SKILLS = ["bravery", "advanced-bravery"];
const LUCK_SKILLS = ["luck", "advanced-luck"];

/** A family's advanced book overrides its normal book across all effect stages. */
export function summonSkillTier(unit: Pick<BattleUnit, "hasSummonSkill">, family: string): 0 | 1 | 2 {
  const normal = family === "divine-blessing" ? "basic-divine-blessing" : family;
  const advanced = family === "divine-blessing" ? "divine-blessing" : `advanced-${family}`;
  return unit.hasSummonSkill(advanced) ? 2 : unit.hasSummonSkill(normal) ? 1 : 0;
}

export function summonSkillValue(unit: Pick<BattleUnit, "hasSummonSkill">, family: string, normal: number, advanced: number): number {
  const tier = summonSkillTier(unit, family);
  // Nascent-spirit super skill book: one more step above advanced, i.e. the advanced-over-normal difference is added once more.
  if (tier === 2 && unit.hasSummonSkill(`super-${family}`)) return advanced * 2 - normal;
  return tier === 2 ? advanced : tier === 1 ? normal : 0;
}

/** Share of melee physical damage a normal or advanced lifesteal book turns into the attacker's own HP. */
export function meleeLifestealBps(unit: Pick<BattleUnit, "hasSummonSkill">): number {
  return summonSkillValue(unit, "lifesteal", 2_000, 3_000);
}

export function hasAnySummonSkill(unit: BattleUnit, skillIds: readonly string[]): boolean {
  return skillIds.some((skillId) => unit.hasSummonSkill(skillId));
}

/** Summons at battle start and mid-battle use the same entry statuses; Yurun Fengze is not extended by Yongheng. */
export function summonEntryStatuses(skillIds: readonly string[], sourceId: string): StatusInstance[] {
  const result: StatusInstance[] = [];
  if (skillIds.includes("charging-assault")) result.push({ statusId: "thickHide", sourceSkillId: "charging-assault", sourceId, remainingRounds: 6 });
  if (skillIds.includes("war-horn")) {
    result.push({ statusId: "defenseUp", sourceSkillId: "war-horn", sourceId, remainingRounds: 4, amount: 0, amountBps: 2_000, defenseScope: "both" });
  }
  if (skillIds.includes("rain-abundance")) {
    result.push({ statusId: "rainAbundance", sourceSkillId: "rain-abundance", sourceId, remainingRounds: 2 });
  }
  // Dragon tripod Shunyin: enters stealth for 1 round when summoned.
  if (skillIds.includes("soul-instant-hide")) {
    result.push({ statusId: "stealthed", sourceSkillId: "soul-instant-hide", sourceId, remainingRounds: 1 });
  }
  return result;
}

export function isBrave(unit: BattleUnit): boolean {
  return hasAnySummonSkill(unit, BRAVERY_SKILLS);
}

/** Sneak attack prevents retaliation and reflected damage, including spell reflection. */
export function hasSneakAttack(unit: BattleUnit): boolean {
  return hasAnySummonSkill(unit, ["sneak-attack", "advanced-sneak-attack", "mhxy-super-sneak-attack"]);
}

/** Ghost creature: has the ghost skill, or entered with the ghost-revive trait. */
export function isGhostCreature(unit: BattleUnit): boolean {
  return unit.isDungeonGhost || summonSkillTier(unit, "ghost") > 0 || unit.hasTrait("summon.delayedRevive");
}

export function isGhostSeal(ability: AbilityDefinition | undefined): boolean {
  return ability?.effect?.kind === "soulFormula" && ability.effect.formula === "fangcun-ghost-seal";
}

export function ghostSealTarget(mode: BattleState["mode"], target: UnitState): boolean {
  const monster = mode === "pve" && target.side === "enemy";
  if (target.condition === "exited" || !monster && target.kind !== "summon") return false;
  return target.ghostSealTarget === true || target.condition === "ghost" || target.dungeonGhost === true
    || target.kind === "summon" && target.traits?.includes("summon.delayedRevive")
    || target.statuses.some(status => status.statusId === "borrowedGhost")
    || target.skillIds?.some(id => id === "ghost" || id === "advanced-ghost") === true;
}

export function isHidden(unit: BattleUnit): boolean {
  return unit.hasStatus("stealthed");
}

/** Night battle, advanced bravery: combat ability is not reduced at night. */
export function ignoresNight(unit: BattleUnit): boolean {
  return hasAnySummonSkill(unit, ["mhxy-super-night-combat", "night-combat", "advanced-night-combat", "advanced-bravery", "night-prowler"]);
}

export function timeFor(unit: BattleUnit, time: BattleTime): BattleTime {
  const entryTime = unit.entryTime ?? time;
  return entryTime.isNight && ignoresNight(unit) ? { ...entryTime, isNight: false } : entryTime;
}

/** A group spell remains a group spell when only one enemy is still alive. */
export function isSingleTargetSpell(abilityId: string | undefined): boolean {
  const ability = abilityId === undefined ? undefined : getAbility(abilityId);
  return ability?.tags.includes("spell") === true && ability.maximumTargets === 1;
}

/** Effect ratio from magic points / agility points: full (level x 5) is 1. */
export function pointsRatioBps(points: number | undefined, level: number): number {
  const full = Math.max(1, level * SUMMON_SKILL.pointsPerLevel);
  return Math.max(0, Math.min(10_000, Math.floor((points ?? 0) * 10_000 / full)));
}

export interface SummonDamageContext {
  source: BattleUnit;
  target: BattleUnit;
  damageKind: "physical" | "magic" | "poison" | "direct";
  element?: AbilityDefinition["element"];
  /** Damage from an active action (not damage over time, not counter or follow-up). */
  isAttack: boolean;
  targetCount: number;
  abilityId?: string;
  time: BattleTime;
  /** Whether the target has already acted this round. */
  targetHasActed: boolean;
}

/** Stage B: the attacker's skill result bonuses add together after cultivation. */
export function summonDamageBonusBps(context: SummonDamageContext): number {
  const { source, target, damageKind } = context;
  if (damageKind !== "physical" && damageKind !== "magic") {
    return 0;
  }
  const enemy = source.side !== target.side;
  let bonus = 0;

  if (enemy) {
    bonus += (source.baseStats.deniedSuperBooks ?? 0) * 1_500;
    if (damageKind === "physical" && source.hasSummonSkill("mhxy-super-night-combat")) bonus += 1_000;
    if (source.hasSummonSkill("phantom-entry") && isHidden(source)) bonus += 1_000;
    // Group or single follows the skill definition, as on the defender's side, even with one enemy left.
    bonus += dragonOutputBonusBps(source.baseStats, damageKind,
      context.abilityId !== undefined && getAbility(context.abilityId).maximumTargets > 1 ? 2 : context.targetCount);
    if (damageKind === "physical") {
      const sneakBps = source.hasSummonSkill("advanced-sneak-attack")
        ? summonSkillValue(source, "sneak-attack", SUMMON_SKILL.sneakAttackResultBps, SUMMON_SKILL.advancedSneakAttackResultBps)
        : source.hasSummonSkill("sneak-attack") ? SUMMON_SKILL.sneakAttackResultBps : 0;
      // Nascent-spirit Qianfeng: doubles the sneak attack bonus when attacking a summon.
      bonus += source.hasSummonSkill("mhxy-super-sneak-attack") ? 1_500 : sneakBps * (isHidden(source) ? 2 : 1) * (target.kind === "summon" && hasNascentEnhance(source, "sneak-attack") ? 2 : 1);
    }
    if (damageKind === "magic") {
      bonus += source.hasSummonSkill("mhxy-super-spirit-resonance") ? 2_500 : summonSkillValue(source, "spirit-resonance", 1_000, 2_000);
    }
    if (hasAnySummonSkill(target, LUCK_SKILLS)) {
      bonus += summonSkillValue(source, "misfortune", 1_000, 3_000);
    }
    if (isBrave(target)) {
      bonus += summonSkillValue(source, "wit", 1_500, 3_000);
    }
    if (summonSkillTier(source, "perception") === 2 && (isHidden(target)
      || target.hasSummonSkill("mhxy-super-invisibility") || summonSkillTier(target, "invisibility") > 0 || summonSkillTier(target, "concealment") > 0)) {
      bonus += hasNascentEnhance(source, "perception") ? 3_000 : 1_500;
    }
    // Counterstrike (niji); a nimble target is not affected by it.
    if (summonSkillTier(target, "nimble") === 0) {
      if (target.statuses.some(isBlessingStatus)) {
        bonus += summonSkillValue(source, "counterstrike", 1_000, 2_000);
      }
      if (!context.targetHasActed) {
        bonus += summonSkillValue(source, "counterstrike", 1_000, 1_500);
      }
    }
    if (source.hasSummonSkill("first-strike") && source.effectiveStats().speed > target.effectiveStats().speed) {
      bonus += source.effectiveStats().summonFirstStrikeDamageBonusBps ?? 0;
    }
    if (damageKind === "physical" && source.hasStatus("momentum") && !isBrave(target)) {
      bonus += summonSkillValue(source, "momentum", 2_000, 3_000);
    }
    if (damageKind === "magic" && source.hasStatus("intimidation") && !isBrave(target)) {
      bonus += summonSkillValue(source, "intimidation", 1_500, 2_500);
    }
    // Nascent-spirit Pohun: targets with divine-blessing revive skills also take the exorcism bonus.
    if (isGhostCreature(target) || hasNascentEnhance(source, "exorcism") && summonSkillTier(target, "divine-blessing") > 0) {
      bonus += source.hasSummonSkill("mhxy-super-exorcism") ? 15_000 : summonSkillValue(source, "exorcism", 5_000, 10_000);
    }
    if (context.time.isNight && summonSkillTier(source, "night-combat") > 0) {
      bonus += summonSkillValue(
        source,
        "night-combat",
        SUMMON_SKILL.nightCombatBonusBps,
        SUMMON_SKILL.advancedNightCombatBonusBps,
      );
    }
    if (summonSkillTier(target, "flight") > 0 || summonSkillTier(target, "nimble") > 0) {
      bonus += summonSkillValue(
        source,
        "precision",
        SUMMON_SKILL.precisionVersusFlightBps,
        SUMMON_SKILL.advancedPrecisionVersusFlightBps,
      );
    }
    if (summonSkillTier(target, "unyielding") > 0) {
      bonus += summonSkillValue(source, "imposing-presence", 500, 2_500);
    }
    const strengthTier = summonSkillTier(target, "strength");
    if (strengthTier > 0) {
      const conversionTier = summonSkillTier(source, "shield-conversion");
      if (conversionTier > 0) bonus += conversionTier === 2 ? 1_000 : 500;
    }
    const reprisalMax = summonSkillValue(source, "reprisal", 2_000, 3_000);
    if (reprisalMax > 0 && summonSkillTier(target, "nimble") === 0) {
      // WEGO uses a linear curve between the published minimum and maximum.
      bonus += 500 + Math.floor((reprisalMax - 500) * (source.baseStats.maxHp - source.hp) / source.baseStats.maxHp);
      if (summonSkillTier(target, "regeneration") > 0) {
        bonus += summonSkillValue(
          source,
          "reprisal",
          SUMMON_SKILL.reprisalVersusRegenerationBps,
          SUMMON_SKILL.advancedReprisalVersusRegenerationBps,
        );
      }
    }
    if (damageKind === "physical") {
      if (source.hasSummonSkill("mhxy-super-combo") || summonSkillTier(source, "combo") > 0 || source.hasSummonSkill("righteous-fury")) bonus -= 2_000;
      if (context.time.isNight && source.hasSummonSkill("night-prowler")) bonus += 1_000;
    }
    bonus -= summonOutputPenaltyBps(source);
    if (context.isAttack && damageKind === "magic" && source.hasSummonSkill("horse-treads-clouds")
      && !isSingleTargetSpell(context.abilityId)) {
      bonus += SUMMON_SKILL.horseGroupSpellBonusBps;
    }
    if (context.isAttack && context.abilityId === "summon_thunder_flash") {
      bonus += thunderFlashBonusBps(source, target);
    }
    if (context.isAttack && context.abilityId === "summon_river_upheaval" && source.hasStatus("weakened")) {
      bonus -= SUMMON_SKILL.riverUpheavalWeakenedPenaltyBps;
    }
  }
  if (damageKind === "physical" && summonSkillTier(source, "composure") > 0) {
    bonus -= SUMMON_SKILL.composurePhysicalPenaltyBps;
  }
  if (damageKind === "physical" && (source.hasSummonSkill("mhxy-super-spirit-focus") || summonSkillTier(source, "spirit-focus") > 0)) {
    bonus -= SUMMON_SKILL.spiritFocusPhysicalPenaltyBps;
  }
  if (damageKind === "physical" && !source.hasSummonSkill("mhxy-super-magic-resistance") && summonSkillTier(source, "magic-resistance") > 0) {
    bonus -= SUMMON_SKILL.magicResistancePhysicalPenaltyBps;
  }
  if (enemy && context.isAttack && context.abilityId === "summon_super_barrier_break") bonus += 2_000;
  if (enemy && context.isAttack && context.abilityId === "summon_barrier_break") {
    bonus += SUMMON_SKILL.barrierBreakBonusBps + (isDefending(target) ? SUMMON_SKILL.barrierBreakVersusDefendBps : 0);
  }
  if (enemy && summonSkillTier(target, "faith-denial") > 0 && isGhostCreature(source)) {
    bonus += SUMMON_SKILL.faithDenialVersusGhostBps;
  }
  if (context.isAttack && damageKind === "magic" && source.hasSummonSkill("mirror-flower-shadow")
    && target.hp * 10_000 < target.baseStats.maxHp * 7_000) bonus += 2_000;
  if (context.isAttack && damageKind === "magic" && source.hasSummonSkill("yaoguang-chase")
    && target.hp * 10_000 < target.baseStats.maxHp * 5_000) bonus += 2_000;
  if (enemy && context.isAttack && context.abilityId === "summon_moonlight_judgment" && target.kind !== "hero") {
    bonus += SUMMON_SKILL.moonlightJudgmentNonHeroBonusBps;
  }
  if (enemy && context.isAttack && context.abilityId === "summon_flying_blossom") {
    bonus += flyingBlossomBonusBps(source, target);
  }
  return bonus;
}

/** Feihua Zhuyue: when attacking a summon with own magic damage above 1.1x the target's, the excess as a fraction of own magic damage is the result bonus, up to +50%. */
export function flyingBlossomBonusBps(source: BattleUnit, target: BattleUnit): number {
  if (target.kind !== "summon") return 0;
  const sourceAttack = source.effectiveStats().magicAttack;
  const threshold = target.effectiveStats().magicAttack * SUMMON_SKILL.flyingBlossomThresholdBps / 10_000;
  if (sourceAttack <= threshold || sourceAttack <= 0) return 0;
  return Math.min(SUMMON_SKILL.flyingBlossomMaxBonusBps, Math.floor((sourceAttack - threshold) * 10_000 / sourceAttack));
}

/** Target vulnerabilities belong to the incoming stage, not the attacker's skill pool. */
export function summonIncomingDamageBonusBps(target: BattleUnit, damageKind: string, element?: AbilityDefinition["element"], targetCount = 1): number {
  const counterElement = element === "water" ? "fire" : element === "earth" ? "water"
    : element === "thunder" ? "earth" : element === "fire" ? "thunder" : undefined;
  return (damageKind === "magic" && element !== undefined
    ? (target.hasSummonSkill(`${element}-weakness`) || element !== "wood" && target.hasStatus(`${element}Weakness`) ? 5_000 : 0) : 0)
    + (damageKind === "magic" && counterElement !== undefined && !target.hasSummonSkill(`mhxy-super-${counterElement}-absorption`) && summonSkillTier(target, `${counterElement}-absorption`) === 1 ? 3_000 : 0)
    + ((damageKind === "physical" || damageKind === "magic") && target.hasStatus("concealmentStealth") && isHidden(target) ? 2_500 : 0)
    + ((damageKind === "physical" || damageKind === "magic")
      ? summonSkillValue(
        target,
        "cleansing",
        SUMMON_SKILL.cleansingIncomingDamageBps,
        SUMMON_SKILL.advancedCleansingIncomingDamageBps,
      ) : 0)
    + (target.hasStatus("weakened") ? SUMMON_SKILL.weakenedIncomingBps : 0)
    + (damageKind === "magic" && targetCount <= 1 && target.hasStatus("rockSoul") ? SUMMON_SKILL.rockSoulSingleMagicVulnerabilityBps : 0);
}

/** The stealth penalty follows the skill, the Buqu penalty follows uses so far; also applies to fixed damage against enemies. */
export function summonOutputPenaltyBps(source: BattleUnit): number {
  return (!source.hasSummonSkill("mhxy-super-invisibility") && summonSkillTier(source, "invisibility") > 0 ? SUMMON_SKILL.invisibilityOutputPenaltyBps : 0)
    + (summonSkillTier(source, "unyielding") > 0 ? Math.min(3_000, source.unyieldingTriggers * 1_000) : 0);
}

/** Damage-taken reduction: shield qi (ignored by counterstrike). */
export function summonDamageReductionBps(
  source: BattleUnit, target: BattleUnit, damageKind: string, targetCount = 1,
  record?: (source: string, bps: number) => void,
): number {
  let reduction = 0;
  function add(id: string, bps: number) {
    if (!bps) return;
    reduction += bps;
    record?.(id, bps);
  }
  if (source.side !== target.side) add("化龙鼎龙纹", dragonReductionBps(target.baseStats, damageKind, targetCount));
  if (damageKind === "physical") {
    if (target.hasStatus("shieldQi") && summonSkillTier(source, "counterstrike") === 0) {
      add(target.hasSummonSkill("advanced-shield-qi") ? "高级盾气" : "盾气", summonSkillValue(target, "shield-qi", 3_000, 4_000));
    }
    if (target.hasSummonSkill("advanced-reflection") && !hasSneakAttack(source)) add("advanced-reflection", 500);
    if (target.hasSummonSkill("sword-heart")) {
      add("sword-heart", targetCount > 1 ? SUMMON_SKILL.swordHeartGroupReductionBps : SUMMON_SKILL.swordHeartSingleReductionBps);
    }
    if (targetCount <= 1 && target.hasStatus("rockSoul")) add("rockSoul", SUMMON_SKILL.rockSoulSingleReductionBps);
  }
  if (damageKind === "physical" || damageKind === "magic") {
    if (target.hasSummonSkill("furnace-mastery")) add("炉火纯青", 1_000);
    if (hasNascentEnhance(target, "luck")) add("元神·幸运", 800);
    if (target.hasStatus("sacredTree")) add("圣树降临", (targetCount > 1 ? 4_000 : 2_000) / (source.kind === "hero" ? 2 : 1));
  }
  if (damageKind === "magic" && target.hasSummonSkill("advanced-faith-denial")) {
    add("advanced-faith-denial", SUMMON_SKILL.faithDenialMagicReductionBps);
  }
  return reduction;
}

/** Defending: gave the defend command this round. */
export function isDefending(unit: BattleUnit): boolean {
  return unit.statuses.some(status => status.statusId === "damageReduction" && status.sourceSkillId === "defend");
}

/** Yewu Qingcheng: fixed damage of own strength x 1.5 + speed / 3, halved against characters. */
export function nightDanceDamage(source: BattleUnit, target: BattleUnit): number {
  const damage = (source.toState().attributePoints?.strength ?? 0) * SUMMON_SKILL.nightDanceStrengthMultiplier
    + source.effectiveStats().speed / SUMMON_SKILL.nightDanceSpeedDivisor;
  return Math.floor(target.kind === "hero" ? damage / 2 : damage);
}

/** Leiguang Shan: the more own magic damage exceeds the target's magic defense, the higher the damage; the difference as a fraction of own magic damage is the result bonus, up to +50%. */
export function thunderFlashBonusBps(source: BattleUnit, target: BattleUnit): number {
  const sourceAttack = source.effectiveStats().magicAttack;
  const targetDefense = target.effectiveStats().magicDefense;
  if (sourceAttack <= 0 || targetDefense >= sourceAttack) {
    return 0;
  }
  return Math.min(
    SUMMON_SKILL.thunderFlashMaxBonusBps,
    Math.floor((sourceAttack - targetDefense) * 10_000 / sourceAttack),
  );
}

/** Blessing statuses: can be cancelled by advanced misfortune, and are the damage-bonus condition for counterstrike. */
export function isBlessingStatus(status: StatusInstance): boolean {
  return BLESSING_STATUS_IDS.has(status.statusId);
}

const BLESSING_STATUS_IDS = new Set<StatusInstance["statusId"]>([
  "attackUp",
  "speedUp",
  "defenseUp",
  "damageReduction",
  "shield",
  "magicImmune",
  "divineBlessing",
  "lifeGuard",
  "spellGuard",
  "clearMirror",
  "sealFocus",
  "momentum",
  "intimidation",
  "shieldQi",
  "rainAbundance",
]);

/** Attribute-type debuffs: focus gives 20% immunity. */
export const ATTRIBUTE_DEBUFF_STATUS_IDS = new Set<StatusInstance["statusId"]>([
  "attackDown",
  "defenseDown",
  "speedDown",
  "healingDown",
  "thunderShock",
  "chaosMark",
]);

export function buildupAttacks(unit: UnitState): string[] {
  if (unit.kind !== "summon") return [];
  return (unit.abilityIds ?? []).filter(id => {
    const ability = getAbility(id);
    return ability.summonOnly && ability.targetSide === "enemy" &&
      (ability.effect?.kind === "damage" || ability.effect?.kind === "multiDamage");
  });
}

const singleSpells: Record<string, string> = {
  summon_blaze: "blaze", summon_water_attack: "water-attack",
  summon_thunder_strike: "thunder-strike", summon_earth_attack: "earth-attack",
};

function masteryTier(actor: Pick<BattleUnit, "hasSummonSkill">, book: string): number {
  const family = book + "-mastery";
  return actor.hasSummonSkill("super-" + family) ? 3 : summonSkillTier(actor, family);
}

export function masterySpiritBonus(actor: BattleUnit, abilityId?: string): number {
  const aptitude = actor.baseStats.summonMagicAptitude;
  const book = abilityId && singleSpells[abilityId];
  if (!aptitude || !book) return 0;
  const tier = masteryTier(actor, book);
  if (!tier) return 0;
  const otherSuper = tier === 3 && Object.values(singleSpells).some(id => id !== book && masteryTier(actor, id) === 3);
  const bonusPercent = tier === 1 ? 50 : tier === 2 ? 100 : otherSuper ? 160 : 120;
  // Apply the extra share of the linear aptitude term before rounding.
  return Math.floor(actor.level * aptitude * bonusPercent * DEFAULT_SUMMON_PANEL_FORMULA.spirit.aptitudeLevelCoefficient / 100_000);
}

export function masteryFollowUps(actor: Pick<BattleUnit, "hasSummonSkill">, abilityId: string) {
  if (!singleSpells[abilityId] || !actor.hasSummonSkill("sumeru-mantra")) return [];
  return Object.entries(singleSpells).flatMap(([id, book]) => {
    if (id === abilityId || !actor.hasSummonSkill(book)) return [];
    const tier = masteryTier(actor, book);
    return tier ? [{ id, multiplier: tier === 1 ? 1_200 : 2_400 }] : [];
  });
}

/** Apply the mastery surcharge before the mana discount. */
export function summonManaCost(actor: Pick<BattleUnit, "level" | "hasSummonSkill">, ability: AbilityDefinition): number {
  const cost = abilityMpCost(ability, actor.level) * (masteryFollowUps(actor, ability.id).length ? 2 : 1);
  if (cost > 0) {
    if (ability.tags.includes("spell") && actor.hasSummonSkill("mhxy-super-wisdom-root")) {
      return "focused" in actor && actor.focused ? 0 : Math.ceil(cost / 2);
    }
    return Math.ceil(cost * (10_000 - summonSkillValue(actor, "wisdom-root", 3_000, 5_000)) / 10_000);
  }
  return cost;
}

/** Focus qi / advanced focus qi: chance that an active skill costs no MP. */
export function focusQiManaFreeChanceBps(actor: BattleUnit): number {
  return actor.hasSummonSkill("advanced-focus-qi")
    ? SUMMON_SKILL.advancedFocusQiManaFreeBps
    : actor.hasSummonSkill("focus-qi")
      ? SUMMON_SKILL.focusQiManaFreeBps
      : 0;
}

/**
 * Per-round HP and MP recovery secondary stats: regeneration restores level x1 / x2 HP at round start, dragon runes add a
 * fixed amount; meditation restores level x0.5 / x1 MP at round end. Battle and the character and summon panels share this calculation.
 */
export function roundRecoveryOf(
  level: number, owner: Pick<BattleUnit, "hasSummonSkill">, dragonRoundHpRegen = 0,
): { hp: number; mp: number } {
  const hp = level * (owner.hasSummonSkill("mhxy-super-regeneration") ? 1 : summonSkillValue(owner, "regeneration", 1, 2)) + dragonRoundHpRegen;
  const mp = owner.hasSummonSkill("mhxy-super-meditation") ? Math.floor(level / 2) : owner.hasSummonSkill("advanced-meditation")
    ? owner.hasSummonSkill("super-meditation") ? Math.floor(level * 1.5) : level
    : owner.hasSummonSkill("meditation")
      ? Math.floor(level / 2)
      : 0;
  return { hp, mp };
}

export function summonRoundRegen(unit: BattleUnit): { hp: number; mp: number } {
  const regen = roundRecoveryOf(unit.level, unit, unit.baseStats.dragonRoundHpRegen ?? 0);
  // Nascent-spirit Huichun, Chengxin: below half HP or MP, regeneration healing and meditation MP recovery double.
  const stats = unit.effectiveStats();
  return {
    hp: regen.hp * (hasNascentEnhance(unit, "regeneration") && unit.hp * 2 < stats.maxHp ? 2 : 1),
    mp: regen.mp * (hasNascentEnhance(unit, "meditation") && unit.mp * 2 < stats.maxMp ? 2 : 1),
  };
}

/** Summon group skills take the target cap from the caster's level. */
export function maximumTargetsFor(actor: Pick<BattleUnit, "level">, ability: AbilityDefinition): number {
  if (ability.id === "summon_skyward") return Math.min(10, Math.floor(actor.level / 15) + 1);
  if (ability.maximumTargetsBelowLevel30 !== undefined && actor.level < 30) return ability.maximumTargetsBelowLevel30;
  if (ability.maximumTargetsBelowLevel60 !== undefined && actor.level < 60) return ability.maximumTargetsBelowLevel60;
  return ability.maximumTargets;
}

/** Output bonus from a dragon tripod vein: one item each by single/group and physical/magic. */
function dragonOutputBonusBps(stats: BaseStats, damageKind: string, targetCount: number): number {
  const group = targetCount > 1;
  if (damageKind === "physical") return (group ? stats.dragonGroupPhysicalBonusBps : stats.dragonSinglePhysicalBonusBps) ?? 0;
  if (damageKind === "magic") return (group ? stats.dragonGroupMagicBonusBps : stats.dragonSingleMagicBonusBps) ?? 0;
  return 0;
}

/** Damage reduction from a dragon tripod vein: physical/magic, group physical, single magic and generic single/group items are added together. */
function dragonReductionBps(stats: BaseStats, damageKind: string, targetCount: number): number {
  if (damageKind !== "physical" && damageKind !== "magic") return 0;
  const group = targetCount > 1;
  return (damageKind === "physical" ? stats.dragonPhysicalReductionBps ?? 0 : stats.dragonMagicReductionBps ?? 0)
    + (damageKind === "physical" && group ? stats.dragonGroupPhysicalReductionBps ?? 0 : 0)
    + (damageKind === "magic" && !group ? stats.dragonSingleMagicReductionBps ?? 0 : 0)
    + ((group ? stats.dragonGroupReductionBps : stats.dragonSingleReductionBps) ?? 0);
}
