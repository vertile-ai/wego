import { DIVINE_BEAST_GROWTH, DIVINE_BEASTS, IMMORTAL_BEASTS, TIANPENG_SPECIES_ID, TIANPENG_TRAINING_STEPS, divineBeastDefinition, type DivineBeastDefinition } from "./divine-beasts";
import { TAOTIE_BEASTS } from "./mhxy-divine-star";
import { MHXY_SUMMON_SKILLS_ENABLED } from "./mhxy-summon-skills";
import { SUMMON_SKILL_CATALOG } from "./summon-skill-catalog";
import { summonGrowthTiers } from "./summon-growth";
import { DEFAULT_SUMMON_ATTRIBUTE_POINTS, type SummonAptitudeRanges } from "./summon-rules";
import { CELESTIAL_GENERAL_GUARANTEED_SKILLS } from "./celestial-general";
import { WILD_SPECIES } from "./world/wild-encounters";
import { summonExperienceForNextLevel } from "./world/experience-curve";
import type { SummonRecord } from "./summons";

/** Summon species templates and per-species lookups: the fixed roster, divine beast templates, and what washing and breeding read per species. */

const SUMMON_EXPERIENCE_PER_LEVEL = summonExperienceForNextLevel(0);

/** Exchange template from the native divine beast table: skills, aptitudes and growth are fixed; active skills come with the innate skills. */
function divineBeastTemplate(beast: DivineBeastDefinition): SummonRecord {
  return {
    id: beast.speciesId,
    speciesId: beast.speciesId,
    speciesName: beast.name,
    name: beast.name,
    referenceName: beast.name,
    isDivineBeast: true,
    type: beast.type,
    level: 95,
    battleLevel: 0,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "天",
    portrait: "",
    modelId: beast.modelId,
    tone: "jade",
    stats: [110, 78, 92],
    aptitudes: { ...beast.aptitudes },
    growth: beast.growth ?? DIVINE_BEAST_GROWTH,
    innateSkillIds: [...beast.innateSkillIds],
    skillIds: [],
    abilityIds: beast.innateSkillIds.flatMap(id => SUMMON_SKILL_CATALOG[id].abilityId ?? []),
    isVariant: false,
  };
}

/**
 * Visible names use the reference game's public bestiary names (public material).
 * Innate skills and carry levels follow the official bestiary: every skill of an ordinary summon enters the wild skill pool,
 * and a divine beast's innate skills are all fixed. English IDs and numbers are WEGO settings.
 */
const TIER_95_SUMMONS: SummonRecord[] = [
  // These three divine beasts are generated from the native divine beast table; their species ids are unchanged.
  ...["biying-sheji", "divine-dragon", "yaoyun-tianju"].map(speciesId => divineBeastTemplate(divineBeastDefinition(speciesId)!)),
  {
    id: "void-plate-knight",
    speciesId: "void-plate-knight",
    speciesName: "死亡骑士",
    name: "死亡骑士",
    referenceName: "死亡骑士",
    type: "输出",
    level: 95,
    battleLevel: 95,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "天",
    portrait: "",
    modelId: "1205",
    tone: "stone",
    stats: [92, 84, 68],
    aptitudes: { attack: 1620, defense: 1480, speed: 1120, magic: 1100, health: 1400 },
    growth: summonGrowthTiers(95)[4]!,
    innateSkillIds: ["ghost", "advanced-counterattack", "desperate-strike"],
    skillIds: ["meditation"],
    abilityIds: ["summon_desperate_strike"],
    isVariant: false,
  },
  {
    id: "frost-silk-dancer",
    speciesId: "frost-silk-dancer",
    speciesName: "雪舞",
    name: "雪舞",
    referenceName: "雪舞",
    type: "输出",
    level: 95,
    battleLevel: 95,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "天",
    portrait: "",
    modelId: "1321",
    tone: "ice",
    stats: [88, 66, 90],
    aptitudes: { attack: 1560, defense: 1220, speed: 1460, magic: 1450, health: 1400 },
    growth: summonGrowthTiers(95)[4]!,
    innateSkillIds: ["river-upheaval", "advanced-frost", "spirit-resonance"],
    skillIds: ["luck"],
    abilityIds: ["summon_river_upheaval"],
    isVariant: false,
  },
  {
    id: "thunder-chant-drake",
    speciesId: "thunder-chant-drake",
    speciesName: "蒲牢",
    name: "蒲牢",
    referenceName: "蒲牢",
    type: "输出",
    level: 95,
    battleLevel: 95,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "天",
    portrait: "",
    modelId: "1670",
    tone: "ice",
    stats: [95, 70, 84],
    aptitudes: { attack: 1640, defense: 1260, speed: 1400, magic: 1500, health: 1400 },
    growth: summonGrowthTiers(95)[4]!,
    innateSkillIds: ["thunder-flash", "focus-qi", "advanced-misfortune"],
    skillIds: ["poison"],
    abilityIds: ["summon_thunder_flash"],
    isVariant: false,
  },
  {
    id: "pyre-warlord",
    speciesId: "pyre-warlord",
    speciesName: "烈焰战神",
    name: "烈焰战神",
    referenceName: "烈焰战神",
    type: "输出",
    level: 95,
    battleLevel: 95,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "玄",
    portrait: "",
    modelId: "1320",
    tone: "ember",
    stats: [96, 80, 72],
    aptitudes: { attack: 1660, defense: 1400, speed: 1200, magic: 1150, health: 1400 },
    growth: summonGrowthTiers(95)[4]!,
    innateSkillIds: ["flame-slash", "advanced-critical"],
    skillIds: ["spirit-resonance", "advanced-fire-absorption"],
    isVariant: false,
  },
  {
    id: "plume-gale-spirit",
    speciesId: "plume-gale-spirit",
    speciesName: "飞羽",
    name: "飞羽",
    referenceName: "飞羽",
    type: "辅助",
    level: 95,
    battleLevel: 105,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "玄",
    portrait: "",
    modelId: "PlumeGaleSpirit",
    tone: "jade",
    stats: [70, 74, 98],
    aptitudes: { attack: 1380, defense: 1340, speed: 1580, magic: 1094, health: 1400 },
    growth: summonGrowthTiers(105)[4]!,
    innateSkillIds: ["advanced-flight", "momentum"],
    skillIds: ["first-strike", "bravery", "counterstrike"],
    isVariant: false,
  },
];

/** Species that never appear in the wild but have aptitude ranges in the native bestiary; reference client data (bestiary table 01320), like the wild species. */
export const NON_WILD_APTITUDE_RANGES: Record<string, { normal: SummonAptitudeRanges; variant: SummonAptitudeRanges }> = {
  // Bestiary entry 1783 飞羽, carry level 105.
  "plume-gale-spirit": {
    normal: { attack: [1237, 1570], defense: [1131, 1436], health: [1154, 1465], magic: [862, 1094], speed: [1245, 1581] },
    variant: { attack: [1311, 1608], defense: [1198, 1470], health: [1223, 1500], magic: [913, 1120], speed: [1319, 1618] },
  },
  // Bestiary entry 4005 赤炎童子, carry level 85.
  "ember-fox": {
    normal: { attack: [1158, 1470], defense: [1093, 1388], health: [1204, 1529], magic: [1020, 1295], speed: [1312, 1666] },
    variant: { attack: [1227, 1505], defense: [1158, 1420], health: [1276, 1565], magic: [1081, 1326], speed: [1390, 1705] },
  },
};

export const INITIAL_SUMMONS: SummonRecord[] = [
  ...TIER_95_SUMMONS,
  {
    id: "frost-fox",
    speciesId: "frost-fox",
    speciesName: "九尾灵狐",
    name: "九尾灵狐",
    referenceName: "九尾灵狐",
    type: "输出",
    level: 60,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "天",
    portrait: "",
    modelId: "1270",
    battleLevel: 85,
    tone: "ice",
    stats: [86, 72, 92],
    aptitudes: { attack: 1200, defense: 1200, speed: 1380, magic: 1500, health: 1400 },
    growth: summonGrowthTiers(85)[4]!,
    innateSkillIds: ["karmic-cycle", "advanced-perception"],
    skillIds: ["wisdom-root", "regeneration"],
    isVariant: false,
  },
  {
    id: "mist-fox",
    speciesId: "mist-fox",
    speciesName: "狐精",
    name: "狐精",
    referenceName: "狐精",
    type: "坐骑",
    level: 48,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "玄",
    portrait: "",
    modelId: "1145",
    battleLevel: 45,
    tone: "jade",
    stats: [70, 76, 86],
    aptitudes: { attack: 1340, defense: 1260, speed: 1450, magic: 1400, health: 1400 },
    growth: summonGrowthTiers(45)[4]!,
    innateSkillIds: ["night-combat", "thunder-weakness"],
    skillIds: ["nimble", "advanced-perception", "advanced-wit"],
    isVariant: false,
  },
  {
    id: "jade-qilin",
    speciesId: "jade-qilin",
    speciesName: "镇岳龙蜥",
    name: "镇岳龙蜥",
    referenceName: "镇岳龙蜥",
    type: "辅助",
    level: 46,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "灵",
    portrait: "",
    modelId: "4008",
    battleLevel: 85,
    tone: "jade",
    stats: [74, 83, 66],
    aptitudes: { attack: 1400, defense: 1470, speed: 1180, magic: 1400, health: 1400 },
    growth: summonGrowthTiers(85)[4]!,
    innateSkillIds: ["advanced-shield-qi", "advanced-poison"],
    skillIds: ["bravery", "sturdiness", "momentum"],
    isVariant: false,
  },
  {
    id: "ember-fox",
    speciesId: "ember-fox",
    speciesName: "赤炎童子",
    name: "赤炎童子",
    referenceName: "赤炎童子",
    type: "输出",
    level: 55,
    experience: 0,
    experienceToNextLevel: SUMMON_EXPERIENCE_PER_LEVEL,
    rarity: "天",
    portrait: "",
    modelId: "4005",
    battleLevel: 85,
    tone: "ember",
    stats: [94, 62, 80],
    aptitudes: { attack: 1580, defense: 1140, speed: 1320, magic: 1400, health: 1400 },
    growth: summonGrowthTiers(85)[4]!,
    innateSkillIds: ["gourd-immortal-art", "advanced-fire-absorption"],
    skillIds: ["nimble", "agility"],
    isVariant: false,
  },
];
for (const summon of INITIAL_SUMMONS) {
  summon.attributePoints ??= { ...DEFAULT_SUMMON_ATTRIBUTE_POINTS };
}

/** Templates for every divine beast in the envoy exchange pool; not part of the initial roster. */
export const DIVINE_BEAST_TEMPLATES: SummonRecord[] = DIVINE_BEASTS.map(divineBeastTemplate);
export const TAOTIE_TEMPLATES: SummonRecord[] = MHXY_SUMMON_SKILLS_ENABLED ? TAOTIE_BEASTS.map(divineBeastTemplate) : [];
export const IMMORTAL_BEAST_TEMPLATES: SummonRecord[] = IMMORTAL_BEASTS.map(divineBeastTemplate);
for (const summon of [...DIVINE_BEAST_TEMPLATES, ...TAOTIE_TEMPLATES, ...IMMORTAL_BEAST_TEMPLATES]) {
  summon.attributePoints ??= { ...DEFAULT_SUMMON_ATTRIBUTE_POINTS };
}

/** Tianpeng's five aptitudes by training count: linear between the untrained and fully trained tiers, rounded. */
export function tianpengAptitudes(training: number): SummonRecord["aptitudes"] {
  const ranges = WILD_SPECIES[TIANPENG_SPECIES_ID]!.aptitudeRanges!;
  const normal = ranges.normal, variant = ranges.variant!;
  const at = (key: keyof typeof normal) => Math.round(normal[key][0] + (variant[key][0] - normal[key][0]) * training / TIANPENG_TRAINING_STEPS);
  return { attack: at("attack"), defense: at("defense"), health: at("health"), magic: at("magic"), speed: at("speed") };
}

/** Species template: the initial roster first, then the divine beast exchange pools. */
export function speciesTemplateOf(speciesId: string): SummonRecord | undefined {
  return INITIAL_SUMMONS.find((entry) => entry.speciesId === speciesId)
    ?? DIVINE_BEAST_TEMPLATES.find((entry) => entry.speciesId === speciesId)
    ?? TAOTIE_TEMPLATES.find((entry) => entry.speciesId === speciesId)
    ?? IMMORTAL_BEAST_TEMPLATES.find((entry) => entry.speciesId === speciesId);
}

/**
 * Skills a bred offspring always keeps for its species, whether or not the parent still has them:
 * a parent that lost an innate skill to a skill book still passes the species' guaranteed skills on.
 */
export function speciesInnateSkillIds(speciesId: string): readonly string[] {
  if (speciesId === "celestial-general") return [...CELESTIAL_GENERAL_GUARANTEED_SKILLS];
  const wild = WILD_SPECIES[speciesId];
  if (wild) return wild.guaranteedSkillIds ?? [];
  return speciesTemplateOf(speciesId)?.innateSkillIds ?? [];
}

/** Species without native aptitude ranges wash around the species base aptitudes, matching the fixed aptitudes at capture. */
export function speciesBaseAptitudes(summon: SummonRecord): SummonRecord["aptitudes"] {
  const wild = WILD_SPECIES[summon.speciesId];
  if (wild?.aptitudes) return { ...wild.aptitudes[summon.isVariant ? "variant" : "normal"] };
  if (wild) {
    const aptitude = summon.isVariant ? 1_404 : 1_300;
    return { attack: aptitude, defense: aptitude, speed: aptitude, magic: aptitude, health: aptitude };
  }
  const initial = speciesTemplateOf(summon.speciesId);
  return { ...(initial ?? summon).aptitudes };
}

/** Washing redraws from the species skill pool, not from the skills this summon still has. */
export function speciesWashPool(summon: SummonRecord): readonly string[] {
  const wild = WILD_SPECIES[summon.speciesId];
  if (wild) return wild.skillIds;
  const initial = speciesTemplateOf(summon.speciesId);
  if (initial) return [...new Set([...initial.innateSkillIds, ...initial.skillIds])];
  return [...new Set([...summon.innateSkillIds, ...summon.skillIds])];
}
