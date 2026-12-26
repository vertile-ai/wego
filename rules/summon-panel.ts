import { getAbility } from "./abilities";
import type { BaseStats } from "./types";
import type { DragonRuneCombatEffects, DragonRuneEffects } from "./dragon-tripod";
import { applySoulSkillLoadoutStats, soulSkillId } from "./soul-skills";
import type { ScenarioSummonLoadout } from "./scenario";
import { isPlayableSummonSpecies, type SummonCollectionSnapshot, type SummonRecord } from "./summons";
import {
  DEFAULT_SUMMON_ATTRIBUTE_POINTS, SUMMON_APTITUDE_MIN, SUMMON_INITIAL_FREE_POINTS, calculateSummonPanel, soulFruitLimitAtLevel,
  summonAttributesAtLevel, summonFreeAttributePointsAtLevel, type SummonAttributePoints, type SummonPanelStats,
} from "./summon-rules";
import { DIVINE_STAR_BONUS_POINTS, DIVINE_STAR_MAX, starSkillIds } from "./mhxy-divine-star";
import { blessOnEntry, isSuperBook, suppressedBooks, type BlessingEntry } from "./mhxy-blessing";
import { isDisabledMhxySkill, mhxyAbilityIds, MHXY_SUMMON_SKILLS_ENABLED } from "./mhxy-summon-skills";
import { SUMMON_SKILL_CATALOG, SUMMON_SKILL_NAMES, type SummonSkillId, type SummonSkillView } from "./summon-skill-catalog";
import { maximumTargetsFor, SUMMON_SKILL, summonManaCost, summonSkillTier, summonSkillValue } from "./summon-skills";
import { abilityMpCost } from "./skill-level";
import { SUMMON_RATING_HIDDEN, summonHiddenRatingMet, summonRatingOf } from "./summon-rating";
import { getSummonRuneEffects } from "./summon-runes";
import { npcCultivationForLevel } from "./npc-units";
import { isImmortalBeastSpecies } from "./divine-beasts";
import { summonGrowthGradeOf, summonGrowthTiers } from "./summon-growth";
import { summonAdornmentAptitudeBonus } from "./summon-adornments";
import { SUMMON_EQUIPMENT_SLOTS, type SummonEquipment } from "./summon-equipment";
import { speciesTemplateOf } from "./summon-species";
import { PlayerError } from "../player-error";

/**
 * A summon's final panel and battle loadout: owned skills, growth grade, attributes with runes, soul fruit and divine nature,
 * adornment aptitudes, the panel itself, and the loadout that enters battle.
 */

/** Display fields of a battle loadout. The game decides them (skins, dyes); the rules only place them. */
export interface SummonAppearance {
  modelId: string;
  nativeDyeColors?: number[];
  adornment: 0 | 1 | 2;
}

export function defaultSummonAppearance(summon: SummonRecord): SummonAppearance {
  return { modelId: summon.modelId, adornment: summon.adornment ?? 0 };
}

/** Panel, skills and battle count only the three valid equipment slots. */
export function summonEquipmentOf(summon: SummonRecord): SummonEquipment[] {
  return SUMMON_EQUIPMENT_SLOTS.flatMap(slot => summon.equipment?.[slot] ?? []);
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/** The rating and the hidden rating ignore star skills. */
export const withoutStar = (summon: SummonRecord): SummonRecord => ({ ...summon, divineStar: undefined });

export function summonSkillsOf(summon: SummonRecord): SummonSkillView[] {
  const owned = new Map<SummonSkillId, SummonSkillView>();
  const add = (id: string, kind: SummonSkillView["sources"][number]["kind"], label: string) => {
    if (isDisabledMhxySkill(id)) return;
    const definition = SUMMON_SKILL_CATALOG[id as SummonSkillId];
    if (!definition) throw new Error(`未知的召唤兽技能：${id}。`);
    const view = owned.get(definition.id) ?? { ...definition, sources: [] };
    view.sources.push({ kind, label });
    owned.set(definition.id, view);
  };
  for (const id of summon.innateSkillIds) add(id, "innate", "天生技能");
  for (const id of summon.skillIds) {
    if (!summon.innateSkillIds.includes(id)) add(id, "learned", "已学技能");
  }
  for (const id of starSkillIds(summon)) add(id, "innate", "升星专属");
  for (const item of summonEquipmentOf(summon)) {
    for (const skill of item.skills ?? []) {
      if (skill.skillId) add(skill.skillId, "equipment", item.referenceName);
    }
  }
  const caster = { level: summon.level, hasSummonSkill: (id: string) => owned.has(id as SummonSkillId) };
  return [...owned.values()].sort((a, b) => a.displayOrder - b.displayOrder).map((view) => {
    if (!view.abilityId) return view;
    const ability = getAbility(view.abilityId);
    return {
      ...view,
      mpCost: ability.tags.includes("spell") ? summonManaCost(caster, ability) : abilityMpCost(ability, summon.level),
      maximumTargets: maximumTargetsFor(caster, ability),
      ...(ability.energyCost === undefined ? {} : { energyCost: ability.energyCost }),
      ...(ability.rageCost === undefined ? {} : { rageCost: ability.rageCost }),
      ...(ability.minimumTargets === undefined ? {} : { minimumTargets: ability.minimumTargets }),
      ...(ability.maximumTargetsBelowLevel30 === undefined ? {} : { maximumTargetsBelowLevel30: ability.maximumTargetsBelowLevel30 }),
      ...(ability.maximumTargetsBelowLevel60 === undefined ? {} : { maximumTargetsBelowLevel60: ability.maximumTargetsBelowLevel60 }),
      ...(ability.targetsBySkillLevel === undefined ? {} : { targetsBySkillLevel: ability.targetsBySkillLevel }),
      ...(ability.targetsBySkillLevelVsSystemOnly ? { targetsBySkillLevelVsSystemOnly: true } : {}),
      ...(ability.targetSelection === undefined ? {} : { targetSelection: ability.targetSelection }),
      ...(ability.randomTargetCount === undefined ? {} : { randomTargetCount: ability.randomTargetCount }),
      ...(ability.additionalTargetCount === undefined ? {} : { additionalTargetCount: ability.additionalTargetCount }),
      ...(ability.targetConditions === undefined ? {} : { targetConditions: ability.targetConditions }),
      ...(ability.requiresStatus === undefined ? {} : { requiresStatus: ability.requiresStatus }),
      ...(ability.consumesStatus === undefined ? {} : { consumesStatus: ability.consumesStatus }),
      ...(ability.prepareIfMissingStatus === undefined ? {} : { prepareIfMissingStatus: ability.prepareIfMissingStatus }),
      ...(ability.minimumHpBps === undefined ? {} : { minimumHpBps: ability.minimumHpBps }),
      ...(ability.maximumHpBps === undefined ? {} : { maximumHpBps: ability.maximumHpBps }),
      ...(ability.actionSpeedMultiplierBps === undefined ? {} : { actionSpeedMultiplierBps: ability.actionSpeedMultiplierBps }),
      ...(ability.actionPriority === undefined ? {} : { actionPriority: ability.actionPriority }),
    };
  });
}

/** Divine and rare beasts have fixed growth with no tiers and always count as the top grade. */
function hasFixedGrowth(summon: SummonRecord): boolean {
  return Boolean(summon.isDivineBeast || summon.isRare || speciesTemplateOf(summon.speciesId)?.isRare);
}

/** Growth grade 1 to 5, shared by the heart colour, first-strike and the super growth fruit; the five tiers are in `summonGrowthTiers`. */
export function summonGrowthGrade(summon: SummonRecord): number {
  return hasFixedGrowth(summon) ? 5 : summonGrowthGradeOf(summon.growth, summon.battleLevel);
}

export function summonGrowthDisplayOf(summon: SummonRecord): { grade: number; rates: number[] } {
  const rates = hasFixedGrowth(summon) ? Array.from({ length: 5 }, () => summon.growth) : summonGrowthTiers(summon.battleLevel);
  return { grade: summonGrowthGrade(summon), rates };
}

export function summonAttributesOf(summon: SummonRecord): SummonAttributePoints {
  const attributes = summonAttributesAtLevel(summon.level, summon.attributePoints);
  const runes = getSummonRuneEffects(summon.runes?.slots);
  for (const key of Object.keys(attributes) as (keyof SummonAttributePoints)[]) {
    attributes[key] += runes.attributePoints[key] + (summon.soulFruit?.points[key] ?? 0);
  }
  // Divine nature: the highest attribute rises by 1%; on a tie only the first one counts.
  if (MHXY_SUMMON_SKILLS_ENABLED && summon.divineStar?.nature === "divine") {
    const highest = (Object.keys(attributes) as (keyof SummonAttributePoints)[]).reduce((best, key) => attributes[key] > attributes[best] ? key : best);
    attributes[highest] = Math.floor(attributes[highest] * 101 / 100);
  }
  return attributes;
}

/** Soul fruit progress: regular fruits eaten, the regular limit at the current level, and breakthroughs. */
export function soulFruitProgressOf(summon: SummonRecord): { eaten: number; limit: number; breakthroughs: number } {
  const eaten = summon.soulFruit?.eaten ?? 0;
  const total = Object.values(summon.soulFruit?.points ?? DEFAULT_SUMMON_ATTRIBUTE_POINTS).reduce((sum, points) => sum + points, 0);
  return { eaten, limit: soulFruitLimitAtLevel(summon.level), breakthroughs: total - eaten };
}

/**
 * Aptitudes including the adornment bonus, shared by the panel, the rating and the snapshot; stored aptitudes exclude it.
 * `adornmentModelId` is the native model id the adornment rule is keyed by; it defaults to the summon's model id.
 */
export function summonEffectiveAptitudes(summon: SummonRecord, adornmentModelId = summon.modelId): SummonRecord["aptitudes"] {
  const bonus = summonAdornmentAptitudeBonus(adornmentModelId, summon.adornment);
  if (bonus === 0) return summon.aptitudes;
  return Object.fromEntries(Object.entries(summon.aptitudes).map(([key, value]) => [key, value === undefined ? value : value + bonus])) as SummonRecord["aptitudes"];
}

/** The one entry point for a summon's panel; battle entry uses the same numbers. */
export function summonPanelOf(summon: SummonRecord, disableFlight = false, dragon?: DragonRuneEffects, adornmentModelId = summon.modelId): SummonPanelStats {
  return summonSnapshotPanelOf({ ...summon, aptitudes: summonEffectiveAptitudes(summon, adornmentModelId) }, disableFlight, dragon);
}

/** Snapshot aptitudes already include the adornment bonus. */
export function summonSnapshotPanelOf(summon: SummonRecord, disableFlight = false, dragon?: DragonRuneEffects): SummonPanelStats {
  return summonSnapshotStats(summon, disableFlight, dragon).panel;
}

export function summonSnapshotStats(summon: SummonRecord, disableFlight: boolean, dragon?: DragonRuneEffects) {
  const collar = summon.equipment?.collar?.baseStats;
  const armor = summon.equipment?.armor?.baseStats;
  const attributes = summonAttributesOf(summon);
  const runes = getSummonRuneEffects(summon.runes?.slots);
  const dragonPanel = dragon?.panel;
  const panelInput = {
    level: summon.level,
    growth: summon.growth,
    aptitudes: summon.aptitudes,
    attributePoints: attributes,
    bonuses: {
      hp: runes.panelBonuses.hp + (dragonPanel?.hp ?? 0),
      attack: (collar?.damage ?? 0) + runes.panelBonuses.attack + (dragonPanel?.attack ?? 0),
      defense: (armor?.defense ?? 0) + (collar?.defense ?? 0) + runes.panelBonuses.defense + (dragonPanel?.defense ?? 0),
      spirit: (collar?.spirit ?? 0) + runes.panelBonuses.spirit,
      speed: (collar?.speed ?? 0) + runes.panelBonuses.speed + (dragonPanel?.speed ?? 0),
      mp: (dragonPanel?.mp ?? 0),
    },
  };
  const skills = new Set(summonSkillsOf(summon).map(skill => skill.id));
  const deniedCount = skills.has("mhxy-super-faith-denial") ? [...skills].filter(id => id !== "mhxy-super-faith-denial" && isSuperBook(id)).length : 0;
  for (const id of suppressedBooks([...skills])) skills.delete(id as SummonSkillId);
  const has = (id: string) => skills.has(id as SummonSkillId);
  const panelWithMagic = calculateSummonPanel(panelInput);
  // Lingshan chant removes magic from spell attack only. Speed and spell defense still use it.
  const basePanel = has("lingshan-chant")
    ? { ...panelWithMagic, spirit: calculateSummonPanel({ ...panelInput, attributePoints: { ...attributes, magic: 0 } }).spirit }
    : panelWithMagic;
  // The chaos dragon rune "base attack up" is a percentage of panel attack.
  const panel = dragonPanel?.attackBonusBps
    ? { ...basePanel, attack: basePanel.attack + Math.floor(basePanel.attack * dragonPanel.attackBonusBps / 10_000) }
    : basePanel;
  const owner = { hasSummonSkill: has };
  const attackPerLevel = has("mhxy-super-strength") ? 0.7 : summonSkillValue(owner, "strength", 0.6, 0.8);
  const magicPerLevel = summonSkillValue(owner, "focus-qi", 0.3, 0.5);
  const gourdHp = has("gourd-immortal-art")
    ? Math.floor(Math.min(SUMMON_SKILL.gourdHpCap, attributes.agility)
      / (attributes.agility < summon.level * SUMMON_SKILL.pointsPerLevel ? 2 : 1)) : 0;
  const speedBonusBps = (has("mhxy-super-agility") ? 2_000 : summonSkillValue(owner, "agility", 1_000, 2_000))
    + (disableFlight ? 0 : summonSkillValue(owner, "flight", 500, 1_000))
    + summonSkillValue(owner, "wit", 500, 500)
    + (has("swift-escape") ? 2_000 : 0)
    + (has("first-strike") ? summonGrowthGrade(summon) * 400 : 0);
  const speed = Math.floor(panel.speed * (10_000 + speedBonusBps) / 10_000);
  const displayedPanel = {
    ...panel,
    attack: panel.attack + Math.floor(summon.level * attackPerLevel)
      + (has("heavenly-law") ? Math.floor(attributes.strength * summon.growth / 5) : 0),
    defense: panel.defense + Math.floor(summon.level * (has("mhxy-super-defense") ? 1 : summonSkillValue(owner, "defense", 0.8, 1.2)))
      - (has("heavenly-law") ? Math.floor(attributes.strength / 5) : 0),
    spirit: panel.spirit + (dragonPanel?.spirit ?? 0) + Math.floor(summon.level * magicPerLevel)
      + (has("holy-infant") ? Math.floor(attributes.magic / 2) : 0)
      + (has("sumeru-mantra") ? Math.floor(attributes.magic * SUMMON_SKILL.sumeruMantraSpiritPerMagic) : 0),
    hp: panel.hp + (has("pure-platform") ? Math.floor(attributes.constitution * summon.growth * 2) : 0)
      + (summonSkillTier(owner, "sturdiness") > 0
      ? summon.level * summonSkillValue(owner, "sturdiness", 3, 4) + 50 : 0) + gourdHp,
    // Sluggish: speed minus level x 0.6, then x 0.8.
    speed: !has("sluggish") ? speed
      : Math.max(1, Math.floor(Math.max(1, speed - Math.floor(summon.level * 0.6)) * 0.8)),
  };
  if (deniedCount) {
    displayedPanel.hp = Math.floor(displayedPanel.hp * (100 + 20 * deniedCount) / 100);
    displayedPanel.defense = Math.floor(displayedPanel.defense * (100 - 5 * deniedCount) / 100);
  }
  if (has("thriving")) displayedPanel.hp = Math.floor(displayedPanel.hp * 140 / 100);
  // Spell defense uses shared spirit before attack-only skills and dragon runes.
  return { panel: displayedPanel, baseSpirit: panelWithMagic.spirit };
}

/** Summon slots each character starts with; the same for every character of an account, one more per silver purchase. WEGO setting. */
export const SUMMON_INITIAL_SLOT_LIMIT = 5;
/** Slot cap. WEGO setting. */
export const SUMMON_MAX_SLOT_LIMIT = 20;
/** The n-th expansion costs n times this much silver; all fifteen expansions total about one million. WEGO setting. */
export const SUMMON_SLOT_EXPANSION_SILVER_STEP = 8_000;

/** Silver for one more slot from the current count; null at the cap. */
export function summonSlotExpansionCost(slotLimit: number): number | null {
  return slotLimit >= SUMMON_MAX_SLOT_LIMIT ? null : (slotLimit - SUMMON_INITIAL_SLOT_LIMIT + 1) * SUMMON_SLOT_EXPANSION_SILVER_STEP;
}

/**
 * Loadout of a capturable wild summon fighting on the enemy side: the same panel and skill pipeline as a player summon,
 * without cultivation, dragon runes or soul skills. Wild summons skip the playable list: species not open for capture fight by the same formulas.
 */
export function wildSummonLoadoutOf(summon: SummonRecord, slot = 0, adornmentModelId = summon.modelId,
  appearanceOf: (summon: SummonRecord) => SummonAppearance = defaultSummonAppearance): ScenarioSummonLoadout {
  return summonRecordLoadout({ ...summon, aptitudes: summonEffectiveAptitudes(summon, adornmentModelId) }, slot, { cultivation: npcCultivationForLevel(0) }, undefined, [], [], appearanceOf);
}

/** A wild summon has the initial fifty free points fewer than a baby of the same level (the reference game's "level-zero wild" rule). */
export function wildFreePoints(level: number): number {
  return summonFreeAttributePointsAtLevel(level) - SUMMON_INITIAL_FREE_POINTS;
}

/** `assignments` maps party slots (0-4) to the summon of the character in that slot. */
export function summonLoadoutOf(
  snapshot: SummonCollectionSnapshot,
  assignments: Record<number, string>,
  dragonFor: (summonId: string) => DragonRuneEffects | undefined = () => undefined,
  /** The two soul skills of the worn soul jade (reference game ids). */
  soulSkillsFor: (summonId: string) => readonly number[] = () => [],
  entry?: BlessingEntry,
  appearanceOf: (summon: SummonRecord) => SummonAppearance = defaultSummonAppearance,
): ScenarioSummonLoadout[] {
  return [0, 1, 2, 3, 4].flatMap((slot) => {
    const summon = snapshot.summons.find((entry) => entry.id === assignments[slot]);
    if (!summon || !isPlayableSummonSpecies(summon.speciesId)) return [];
    const { pet, upgrades } = blessOnEntry(summon, entry);
    const loadout = summonRecordLoadout(pet, slot, snapshot, dragonFor(summon.id), soulSkillsFor(summon.id), [], appearanceOf);
    if (upgrades.length) loadout.blessingUpgrades = upgrades.map(id => (SUMMON_SKILL_NAMES as Record<string, string>)[id]!);
    return [loadout];
  });
}

/** Battle-start loadout of a benched summon; the blessing is rolled when it enters, but reads only the record, dragon runes and soul skills from battle start. */
export interface CarriedSummonLoadout extends ScenarioSummonLoadout {
  blessedOnEntry?: (entry: BlessingEntry) => ScenarioSummonLoadout | undefined;
}

export function carriedSummonLoadoutOf(
  snapshot: SummonCollectionSnapshot,
  assignments: Record<number, string>,
  dragonFor: (summonId: string) => DragonRuneEffects | undefined,
  soulSkillsFor: (summonId: string) => readonly number[],
  appearanceOf: (summon: SummonRecord) => SummonAppearance = defaultSummonAppearance,
): CarriedSummonLoadout[] {
  return summonLoadoutOf(snapshot, assignments, dragonFor, soulSkillsFor, undefined, appearanceOf).map((loadout): CarriedSummonLoadout => {
    const summon = snapshot.summons.find(entry => entry.id === loadout.id)!;
    if (!MHXY_SUMMON_SKILLS_ENABLED || !summon.mhxyBlessing) return loadout;
    const dragon = structuredClone(dragonFor(summon.id));
    const soulSkills = [...soulSkillsFor(summon.id)];
    return { ...loadout, blessedOnEntry: entry => summonLoadoutOf(snapshot, assignments, () => dragon, () => soulSkills, entry, appearanceOf)[0] };
  });
}

/** Battle loadout of one summon record; nascent spirits use the same pipeline to bring skill books, beast taming, soul skills and gear into battle. */
export function summonRecordLoadout(
  // Pass the effective aptitudes from the collection or spirit snapshot.
  summon: SummonRecord,
  slot: number,
  snapshot: Pick<SummonCollectionSnapshot, "cultivation" | "beastTaming">,
  dragon: DragonRuneEffects | undefined,
  soulSkills: readonly number[],
  /** Nascent spirit traits outside the skill book catalog (book upgrades, super books, exclusive mastery), judged with the books and carried into the unit. */
  extraSkillIds: readonly string[] = [],
  /** Display fields (model, dye, shown adornment) the game supplies; the default shows the record's own model. */
  appearanceOf: (summon: SummonRecord) => SummonAppearance = defaultSummonAppearance,
): ScenarioSummonLoadout {
  const equipment = summonEquipmentOf(summon);
  const rawSkills = summonSkillsOf(summon);
  const blocked = suppressedBooks(rawSkills.map(skill => skill.id));
  const ownedSkills = rawSkills.filter(skill => !blocked.has(skill.id));
  const deniedCount = ownedSkills.some(skill => skill.id === "mhxy-super-faith-denial")
    ? rawSkills.filter(skill => blocked.has(skill.id) && isSuperBook(skill.id)).length : 0;
  const abilityIds = unique([
    ...ownedSkills.flatMap((skill) => skill.abilityId ? [skill.abilityId] : []),
    // After sword-mountains is used in PvP, the purple gourd is usable for one round; the skill is selectable only with the gourd status.
    ...(ownedSkills.some((skill) => skill.id === "sword-mountains") ? ["summon_purple_gourd" as const] : []),
    ...equipment.flatMap((item) => (item.skills ?? [])
      .flatMap((skill) => skill.abilityId && !blocked.has(skill.skillId ?? "") && (MHXY_SUMMON_SKILLS_ENABLED || !mhxyAbilityIds.includes(skill.abilityId)) ? [skill.abilityId] : [])),
  ]);
  const dragonCombat = dragon?.combat;
  const { panel, baseSpirit } = summonSnapshotStats(summon, false, dragon);
  const bookIds = [...ownedSkills.map((skill) => skill.id), ...extraSkillIds.filter(id => !isDisabledMhxySkill(id)) as SummonSkillId[]];
  const soulIds = soulSkills.map(soulSkillId);
  const has = (skillId: string) => bookIds.includes(skillId as SummonSkillId);
  const owner = { hasSummonSkill: has };
  const skills = unique([
    ...(summon.combatSkills ?? []),
    ...(has("advanced-judgment") ? ["advancedJudgment" as const] : []),
  ]);
  const thriving = has("thriving");
  const hasDivineBlessing = !thriving && (has("pomelo-rebirth") || summonSkillTier(owner, "divine-blessing") > 0);
  const traits = unique([
    ...(summon.traits ?? []),
    ...(summon.isDivineBeast ? ["summon.divineBeast" as const] : []),
    ...(isImmortalBeastSpecies(summon.speciesId) ? ["summon.fearImmunity" as const] : []),
    ...(hasDivineBlessing ? ["summon.divineBlessing" as const] : []),
    // Ghost: does not leave the field on death and revives after 5 rounds.
    ...(!thriving && summonSkillTier(owner, "ghost") > 0 ? ["summon.delayedRevive" as const] : []),
  ]);
  const attributePoints = summonAttributesOf(summon);
  // Advanced flight: physical dodge +10%, physical hit +15%; nimble: physical dodge +10%; advanced perception: physical hit +5%.
  const dodgeBps = (has("mhxy-super-flight") ? 1_000 : 0) + summonSkillValue(owner, "flight", 500, 1_000)
    + summonSkillValue(owner, "nimble", 1_000, 1_500) + (has("advanced-miracle") ? 500 : 0)
    + (has("swift-escape") ? 1_000 : 0) + (has("night-prowler") ? 1_000 : 0)
    + (has("mhxy-super-spirit-focus") || has("advanced-spirit-focus") ? SUMMON_SKILL.spiritFocusDodgeBps : 0)
    + (dragonCombat?.physicalDodgeBps ?? 0);
  const hitBonusBps = (has("mhxy-super-flight") ? 2_000 : 0) + summonSkillValue(owner, "flight", 1_000, 1_500)
    + (has("advanced-perception") ? has("super-perception") ? 1_000 : 500 : 0) + summonSkillValue(owner, "precision", 2_000, 4_000)
    + (dragonCombat?.physicalHitBps ?? 0);
  const magicHitBonusBps = summonSkillValue(owner, "precision", 1_000, 1_500) + (dragonCombat?.magicHitBps ?? 0);
  const magicDodgeBps = (!has("mhxy-super-luck") && has("advanced-luck") ? 500 : 0) + (dragonCombat?.magicDodgeBps ?? 0);
  const healingReceivedBps = summonSkillValue(owner, "self-healing", 2_000, 3_000) + (dragonCombat?.healingReceivedBps ?? 0);
  const physicalCriticalChanceBps = (has("mhxy-super-critical") ? 2_000 : summonSkillValue(owner, "critical", 1_000, 2_000)) + (dragonCombat?.physicalCriticalChanceBps ?? 0);
  const magicCriticalChanceBps = (has("mhxy-super-magic-critical") ? 2_000 : summonSkillValue(owner, "magic-critical", 1_000, 2_000))
    + (has("defiant-pride") ? 5_000 : 0) + (dragonCombat?.magicCriticalChanceBps ?? 0);
  const look = appearanceOf(summon);
  return {
    id: summon.id,
    label: summon.name,
    ...(MHXY_SUMMON_SKILLS_ENABLED ? { speciesId: summon.speciesId } : {}),
    modelId: look.modelId,
    ...(look.nativeDyeColors ? { nativeDyeColors: look.nativeDyeColors } : {}),
    adornment: look.adornment,
    level: summon.level,
    partyIndex: slot,
    ...(abilityIds.length === 0 ? {} : { abilityIds }),
    skillIds: [...bookIds, ...soulIds],
    ...(MHXY_SUMMON_SKILLS_ENABLED && (summon.divineStar || has("natural-selection"))
      ? { starBattle: { level: summon.divineStar?.level ?? 0, ...(summon.divineStar?.nature ? { nature: summon.divineStar.nature } : {}) } } : {}),
    attributePoints: {
      vitality: attributePoints.constitution, strength: attributePoints.strength,
      intellect: attributePoints.magic, guard: attributePoints.endurance, agility: attributePoints.agility,
    },
    ...(summon.beastTamingSkillIds?.length ? { beastTaming: {
      skillIds: [...summon.beastTamingSkillIds], level: snapshot.beastTaming?.level ?? summon.level,
      strength: attributePoints.strength,
    } } : {}),
    ...(skills.length === 0 ? {} : { skills }),
    ...(traits.length === 0 ? {} : { traits }),
    cultivation: snapshot.cultivation,
    summonRuneEffects: getSummonRuneEffects(summon.runes?.slots),
    combatStats: {
      // Panel values go straight into battle; Hongyu, Jianpo and Qianxi apply their entry effects by their own rules.
      ...applySoulSkillLoadoutStats({
        maxHp: panel.hp,
        hp: panel.hp,
        physicalDefense: panel.defense,
        magicDefense: Math.floor((baseSpirit + (dragon?.panel.magicDefense ?? 0)
          + Math.floor(summon.level * (has("mhxy-super-magic-resistance") ? 0.8
            : summonSkillValue(owner, "magic-resistance", 0.6, SUMMON_SKILL.advancedMagicResistancePerLevel)))
          // lingshan-chant: magic defense rises by magic x growth.
          + (has("lingshan-chant") ? Math.floor(attributePoints.magic * summon.growth) : 0)) * (100 - 5 * deniedCount) / 100),
        speed: panel.speed,
      }, soulIds, { strength: attributePoints.strength, intellect: attributePoints.magic, agility: attributePoints.agility },
      summon.level),
      maxMp: panel.mp,
      physicalAttack: panel.attack,
      magicAttack: panel.spirit,
      spiritualPower: baseSpirit,
      physicalHit: panel.hit,
      physicalDodge: Math.floor(panel.dodge * (has("mhxy-super-flight") ? 130 : 100) / 100),
      ...(summonSkillTier(owner, "flight") === 1
        ? { flightSpeedBonus: panel.speed - summonSnapshotPanelOf(summon, true, dragon).speed } : {}),
      ...(dodgeBps === 0 ? {} : { physicalDodgeRateBps: dodgeBps }),
      ...(hitBonusBps === 0
        ? {}
        : { physicalHitRateBps: 10_000 + hitBonusBps }),
      ...(magicHitBonusBps > 0 ? { magicHitRateBps: 10_000 + magicHitBonusBps } : {}),
      ...(magicDodgeBps > 0 ? { magicDodgeRateBps: magicDodgeBps } : {}),
      ...(healingReceivedBps > 0 ? { healingReceivedBps } : {}),
      ...(deniedCount ? { deniedSuperBooks: deniedCount } : {}),
      summonMagicPoints: attributePoints.magic,
      ...(MHXY_SUMMON_SKILLS_ENABLED && bookIds.some(id => id.endsWith("-mastery") && id !== "furnace-mastery")
        ? { summonMagicAptitude: summon.aptitudes.magic ?? SUMMON_APTITUDE_MIN } : {}),
      summonAgilityPoints: attributePoints.agility,
      ...(hasDivineBlessing ? {
        // Both tiers use the same constitution share before the owner's fortune bonus.
        summonDivineBlessingChanceMultiplierBps: Math.max(0, 10_000 - Math.floor(
          attributePoints.constitution * 10_000 / Math.max(1, Object.values(attributePoints).reduce((sum, points) => sum + points, 0)),
        )),
      } : {}),
      // first-strike: damage against slower targets rises by growth grade.
      ...(has("first-strike") ? { summonFirstStrikeDamageBonusBps: summonGrowthGrade(summon) * 700 } : {}),
      // yaoguang-chase: growth grade sets the chance that spells prefer the lowest-HP target.
      ...(has("yaoguang-chase") ? { summonYaoguangChaseChanceBps: summonGrowthGrade(summon) * 2_500 } : {}),
      // Advanced critical: +20% physical critical chance.
      // Only the critical and magic-critical books raise the multiplier to 2x; a chaos dragon rune chance alone keeps the default multiplier.
      ...(physicalCriticalChanceBps > 0 ? { physicalCriticalChanceBps } : {}),
      ...(summonSkillTier(owner, "critical") > 0 ? { physicalCriticalMultiplierBps: has("super-critical") ? 25_000 : 20_000 } : {}),
      ...(magicCriticalChanceBps > 0 ? { magicCriticalChanceBps } : {}),
      ...(summonSkillTier(owner, "magic-critical") > 0 ? { magicCriticalMultiplierBps: has("super-magic-critical") ? 25_000 : 20_000 } : {}),
      // Advanced element absorption: 25% chance to absorb a spell of that element, healing at most level x 3; canghai dragon runes add absorb chance directly.
      ...absorbChances(owner, dragonCombat),
      ...(dragonCombat ? dragonCombatStats(dragonCombat) : {}),
    },
  };
}

function absorbChances(owner: { hasSummonSkill: (id: string) => boolean }, dragon?: DragonRuneCombatEffects): Partial<BaseStats> {
  const chance = (family: string, dragonBps = 0) => owner.hasSummonSkill(`mhxy-super-${family}`) ? 10_000
    : (summonSkillTier(owner, family) > 0 ? SUMMON_SKILL.elementAbsorbChanceBps : 0) + dragonBps;
  const entries = {
    fireAbsorbChanceBps: chance("fire-absorption", dragon?.fireAbsorbBps),
    earthAbsorbChanceBps: chance("earth-absorption", dragon?.earthAbsorbBps),
    waterAbsorbChanceBps: chance("water-absorption", dragon?.waterAbsorbBps),
    thunderAbsorbChanceBps: chance("thunder-absorption", dragon?.thunderAbsorbBps),
  };
  return Object.fromEntries(Object.entries(entries).filter(([, value]) => value > 0));
}

/** Battle fields from an attached dragon tripod page; flat values are used as the skill gives them. */
function dragonCombatStats(dragon: DragonRuneCombatEffects): Partial<BaseStats> {
  const entries: Partial<BaseStats> = {
    dragonDamageFlat: dragon.damageFlat,
    dragonIncomingFlatReduction: dragon.incomingFlatReduction,
    dragonRoundHpRegen: dragon.roundHpRegen,
    dragonProtectionChanceBps: dragon.protectionChanceBps,
    dragonSinglePhysicalBonusBps: dragon.singlePhysicalBonusBps,
    dragonGroupPhysicalBonusBps: dragon.groupPhysicalBonusBps,
    dragonSingleMagicBonusBps: dragon.singleMagicBonusBps,
    dragonGroupMagicBonusBps: dragon.groupMagicBonusBps,
    dragonPhysicalReductionBps: dragon.physicalReductionBps,
    dragonMagicReductionBps: dragon.magicReductionBps,
    dragonGroupPhysicalReductionBps: dragon.groupPhysicalReductionBps,
    dragonSingleMagicReductionBps: dragon.singleMagicReductionBps,
    dragonGroupReductionBps: dragon.groupReductionBps,
    dragonSingleReductionBps: dragon.singleReductionBps,
    dragonCriticalBerserkReductionBps: dragon.criticalDamageReductionBps,
    dragonPhysicalCriticalDamageBonusBps: dragon.physicalCriticalDamageBonusBps,
    dragonMagicCriticalDamageBonusBps: dragon.magicCriticalDamageBonusBps,
    physicalCriticalResistanceBps: dragon.criticalResistanceBps,
    sealResistanceBps: dragon.sealResistanceBps,
    physicalDefenseIgnoreBps: dragon.physicalDefenseIgnoreBps,
  };
  return Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== 0));
}

/** Free points already allocated. */
export function summonSpentFreePoints(summon: SummonRecord): number {
  return Object.values(summon.attributePoints ?? DEFAULT_SUMMON_ATTRIBUTE_POINTS).reduce((sum, points) => sum + points, 0);
}

/** Free point budget: the level budget, plus fifty with hidden rating X, plus the two-star divine bonus. */
export function summonFreePointBudget(summon: SummonRecord, dragonPhase: number): number {
  const hidden = summonHiddenRatingMet({
    skills: summonSkillsOf(withoutStar(summon)),
    equipment: summonEquipmentOf(summon),
    runes: summon.runes?.slots,
    dragonPhase,
  });
  const base = summon.captureForm === "wild" ? wildFreePoints(summon.level) : summonFreeAttributePointsAtLevel(summon.level);
  return base + (hidden ? SUMMON_RATING_HIDDEN.bonusAttributePoints : 0)
    + (MHXY_SUMMON_SKILLS_ENABLED && (summon.divineStar?.level ?? 0) >= 2 ? DIVINE_STAR_BONUS_POINTS : 0);
}

/** The summon's rating as shown in the collection. */
export function summonRatingFor(summon: SummonRecord, dragonPhase: number, adornmentModelId = summon.modelId) {
  return summonRatingOf({
    growth: summon.growth,
    aptitudes: summonEffectiveAptitudes(summon, adornmentModelId),
    skills: summonSkillsOf(withoutStar(summon)),
    // The attribute total includes unallocated potential and soul fruit points.
    attributes: { ...summonAttributesOf(summon), potential: Math.max(0, summonFreePointBudget(summon, dragonPhase)
      - summonSpentFreePoints(summon)) },
    equipment: summonEquipmentOf(summon),
    runes: summon.runes?.slots,
    dragonPhase,
  });
}

/** Both must be under three stars with the same star level and species; the physical and magic taotie are two species. */
export function assertStarMerge(summon: SummonRecord, material: SummonRecord): void {
  if (summon.id === material.id) throw new PlayerError("升星需要两只神兽。");
  const level = summon.divineStar?.level ?? 0;
  if (level < 1) throw new PlayerError("请先开启星级。");
  if (level >= DIVINE_STAR_MAX) throw new PlayerError(`${summon.name}已经是三星神兽。`);
  if (material.speciesId !== summon.speciesId || material.divineStar?.level !== level) throw new PlayerError("升星需要两只同种类、同类型、同星级的神兽。");
}
