import { withPhysicalAttack, type AttributeId } from "./build";
import type { BaseStats } from "./types";
import { SUMMON_SKILL } from "./summon-skill-constants";
import { SINGLE_SPELL_ALIASES, SUMMON_SKILL_CATALOG, type SummonSkillId } from "./summon-skill-catalog";
import { WILD_SPECIES } from "./world/wild-encounters";
import { isPlayableSummonSpecies } from "./summons";
import { PlayerError } from "../player-error";
import { NATIVE_CARD_TEXT, type NativeCardText } from "./transformation-card-data";

export type TransformationCardVariant = "normal" | "mutated";
export type TransformationAttributeId = Exclude<AttributeId, "fortune">;
export const TRANSFORMATION_ATTRIBUTE_CHOICES = [
  { id: "vitality", label: "体质", points: 16 },
  { id: "guard", label: "耐力", points: 16 },
  { id: "agility", label: "敏捷", points: 16 },
  { id: "strength", label: "力量", points: 16 },
  { id: "intellect", label: "魔力", points: 16 },
] as const;
export const TRANSFORMATION_BONUS_CHOICES = [
  { id: "maxHp", label: "气血上限", amount: 115, primary: "agility", secondary: "vitality" },
  { id: "physicalDefense", label: "防御", amount: 65, primary: "intellect", secondary: "guard" },
  { id: "speed", label: "速度", amount: 22, primary: "strength", secondary: "agility" },
  { id: "physicalAttack", label: "攻击", amount: 55, primary: "guard", secondary: "strength" },
  { id: "maxMp", label: "魔法上限", amount: 331, primary: "vitality", secondary: "intellect" },
] as const;
export const TRANSFORMATION_CUSTOMIZATION = {
  attributes: TRANSFORMATION_ATTRIBUTE_CHOICES,
  bonuses: TRANSFORMATION_BONUS_CHOICES,
  primaryPoints: 25,
  secondaryPoints: 8,
};

/**
 * Transformation cards are standalone bag items: they only borrow a summon's model and one implemented summon
 * passive, and never create, replace or edit summon records.
 */
export interface TransformationCardDefinition {
  /** WEGO item entity ID; old cards keep 10014 to 10020, WEGO cards start at 20000, generated native cards use 30000 + native item ID. */
  entityId: number;
  itemId: string;
  /** Matches the stable species ID in the codex; species sharing a model cannot be told apart by modelId alone. */
  speciesId: string;
  /** Fixed battle level of the species, used to tier the card base; does not change with training level. */
  carryLevel: number;
  tier: 1 | 2 | 3;
  label: string;
  referenceSources: string[];
  modelId: string;
  iconImage: string;
  variant: TransformationCardVariant;
  maxUses: number;
  durationShichen: number;
  statModifiers: Partial<BaseStats>;
  /** Native modifier computed as a percentage of the pre-transformation panel, in basis points. */
  statPercentBps?: Partial<Record<TransformationPercentStat, number>>;
  customization: typeof TRANSFORMATION_CUSTOMIZATION;
  selection?: { attributeId: TransformationAttributeId; bonusId: typeof TRANSFORMATION_BONUS_CHOICES[number]["id"] };
  attributeBonuses?: Partial<Record<TransformationAttributeId, number>>;
  /** Skill the transformation gives the leading hero; cards the reference game lists with "attached skill: none" have no skill. */
  skillId?: SummonSkillId;
  skillName: string;
  skillDescription: string;
  /** Native item ID of this card in the reference item table; absent on cards WEGO made up. Duplicate WEGO cards share it. */
  nativeItemId?: number;
}

type TransformationPercentStat = "maxHp" | "physicalAttack" | "physicalDefense" | "speed" | "magicAttack";

const NEW_CARD_ENTITY_BASE = 20_000;

type CardInput = Omit<TransformationCardDefinition, "skillName" | "skillDescription" | "tier" | "maxUses" | "durationShichen" | "customization" | "selection" | "attributeBonuses" | "statPercentBps">;

/** Attribute names in the native description and their panel fields; "attack" and "HP" are alternate names of the same field. */
const NATIVE_STAT_KEYS: Readonly<Record<string, TransformationPercentStat>> = {
  气血上限: "maxHp", 气血: "maxHp", 防御: "physicalDefense", 速度: "speed", 攻击力: "physicalAttack", 攻击: "physicalAttack", 灵力: "magicAttack",
};

const SKILL_ID_BY_LABEL = new Map(Object.values(SUMMON_SKILL_CATALOG).map(skill => [skill.label, skill.id]));
for (const [label, id] of Object.entries(SINGLE_SPELL_ALIASES)) SKILL_ID_BY_LABEL.set(label, id);

function nativeCardFields([itemNumber, skillText, statText]: NativeCardText) {
  const skillId = skillText === "无" ? undefined : SKILL_ID_BY_LABEL.get(skillText);
  if (skillText !== "无" && !skillId) throw new Error(`原版变身卡技能不在召唤兽技能目录中：${skillText}`);
  const statModifiers: Partial<BaseStats> = {};
  const statPercentBps: Partial<Record<TransformationPercentStat, number>> = {};
  for (const part of statText === "无" ? [] : statText.split(/[；、\s]+/)) {
    const match = /^(.+?)([+-]\d+)(%?)$/.exec(part);
    const key = match && NATIVE_STAT_KEYS[match[1]!];
    if (!match || !key) throw new PlayerError(`无法识别的原版变身卡属性：${part}`);
    if (match[3]) statPercentBps[key] = Number(match[2]) * 100;
    else statModifiers[key] = Number(match[2]);
  }
  return {
    skillId, statModifiers,
    ...(Object.keys(statPercentBps).length > 0 ? { statPercentBps } : {}),
    referenceSources: [`幻唐志物品表（模块01393）物品编号${itemNumber}`],
    nativeItemId: itemNumber,
  };
}

export function transformationCardTier(carryLevel: number): 1 | 2 | 3 {
  return carryLevel <= 45 ? 1 : carryLevel <= 85 ? 2 : 3;
}

const cardName = (label: string) => label.replace(/变身卡(·变异)?$/, "");

function card(input: CardInput): TransformationCardDefinition {
  const native: NativeCardText | undefined = NATIVE_CARD_TEXT[cardName(input.label)]?.[input.variant];
  const resolved = native ? { ...input, ...nativeCardFields(native) } : input;
  const skill = resolved.skillId === undefined ? undefined : SUMMON_SKILL_CATALOG[resolved.skillId];
  if (!native && !skill) throw new Error(`变身卡技能不在召唤兽技能目录中：${input.skillId}`);
  const tier = transformationCardTier(input.carryLevel);
  return {
    ...resolved,
    tier,
    maxUses: tier + 5,
    durationShichen: tier * (tier + 5) * 12,
    customization: TRANSFORMATION_CUSTOMIZATION,
    label: input.label.includes("变身卡") ? input.label : `${input.label}变身卡`,
    skillName: skill?.label ?? "无",
    skillDescription: skill?.description ?? "",
  };
}

/** Converts the card's fixed and percentage modifiers into one fixed modifier; percentages use the pre-transformation panel as the base, and base HP for max HP. */
export function transformationStatModifiers(
  definition: Pick<TransformationCardDefinition, "statModifiers" | "statPercentBps">,
  baseStats: BaseStats,
): Partial<BaseStats> {
  const result = { ...definition.statModifiers };
  for (const [key, bps] of Object.entries(definition.statPercentBps ?? {}) as Array<[TransformationPercentStat, number]>) {
    // The HP percentage counts base HP only, so body strengthening and the "strong" passive do not enlarge it.
    const base = key === "maxHp" ? baseStats.baseMaxHp ?? baseStats.maxHp : baseStats[key];
    result[key] = (result[key] ?? 0) + Math.trunc(base * bps / 10_000);
  }
  return result;
}

export function customizeTransformationCard(card: TransformationCardDefinition, attributeId: unknown, bonusId: unknown): TransformationCardDefinition {
  const attribute = TRANSFORMATION_ATTRIBUTE_CHOICES.find(choice => choice.id === attributeId);
  const bonus = TRANSFORMATION_BONUS_CHOICES.find(choice => choice.id === bonusId);
  if (!attribute) throw new Error("请选择体质、耐力、敏捷、力量或魔力中的一项基础属性。");
  if (!bonus) throw new Error("请选择气血、防御、速度、攻击或魔法上限中的一套附加方案。");
  const attributeBonuses: Partial<Record<TransformationAttributeId, number>> = { [attribute.id]: attribute.points };
  attributeBonuses[bonus.primary] = (attributeBonuses[bonus.primary] ?? 0) + TRANSFORMATION_CUSTOMIZATION.primaryPoints;
  attributeBonuses[bonus.secondary] = (attributeBonuses[bonus.secondary] ?? 0) + TRANSFORMATION_CUSTOMIZATION.secondaryPoints;
  return {
    ...card,
    selection: { attributeId: attribute.id, bonusId: bonus.id },
    attributeBonuses,
    statModifiers: { ...card.statModifiers, [bonus.id]: (card.statModifiers[bonus.id] ?? 0) + bonus.amount },
  };
}

const OLD_CARDS: readonly TransformationCardDefinition[] = [
  card({
    entityId: 10_014,
    itemId: "transform_spirit_fox",
    speciesId: "frost-fox",
    carryLevel: 85,
    label: "九尾灵狐变身卡",
    referenceSources: [],
    modelId: "1270",
    iconImage: "",
    variant: "normal",
    statModifiers: {},
  }),
  card({
    entityId: 10_015,
    itemId: "transform_spirit_fox_mutated",
    speciesId: "frost-fox",
    carryLevel: 85,
    label: "九尾灵狐变身卡·变异",
    referenceSources: [],
    modelId: "1270",
    iconImage: "",
    variant: "mutated",
    statModifiers: {},
  }),
  card({
    entityId: 10_016,
    itemId: "transform_plume_gale_spirit",
    speciesId: "plume-gale-spirit",
    carryLevel: 105,
    label: "飞羽变身卡",
    referenceSources: [],
    modelId: "PlumeGaleSpirit",
    iconImage: "",
    variant: "normal",
    statModifiers: { speed: 22, magicAttack: -35 },
    skillId: "advanced-flight",
  }),
  card({
    entityId: 10_017,
    itemId: "transform_thunder_chant_drake",
    speciesId: "thunder-chant-drake",
    carryLevel: 95,
    label: "蒲牢变身卡",
    referenceSources: [],
    modelId: "1670",
    iconImage: "",
    variant: "normal",
    statModifiers: {},
  }),
  card({
    entityId: 10_018,
    itemId: "transform_void_plate_knight",
    speciesId: "void-plate-knight",
    carryLevel: 95,
    label: "死亡骑士变身卡",
    referenceSources: [],
    modelId: "1205",
    iconImage: "",
    variant: "normal",
    statModifiers: {},
  }),
  card({
    entityId: 10_019,
    itemId: "transform_emerald_shadow_naga",
    speciesId: "biying-sheji",
    carryLevel: 0,
    label: "神兽青蛇变身卡",
    referenceSources: [],
    modelId: "EmeraldShadowNaga",
    iconImage: "",
    variant: "normal",
    statModifiers: {},
  }),
];

/** Species in the starting collection. Only the minimal fields the card needs are stored here, to avoid a cycle with the summon store. */
const INITIAL_CARD_INPUTS: readonly Omit<CardInput, "entityId" | "itemId" | "variant">[] = [
  { speciesId: "yaoyun-tianju", carryLevel: 0, label: "神兽龙马", modelId: "SolarCloudSteed", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "divine-dragon", carryLevel: 0, label: "神兽玉龙将", modelId: "DivineDragon", iconImage: "", referenceSources: [], statModifiers: {} },
  // Natively only a normal card; the only level-119 judgment card that does not change speed.
  { speciesId: "native-special-3009", carryLevel: 0, label: "神兽玉兔", modelId: "3009", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "void-plate-knight", carryLevel: 95, label: "死亡骑士", modelId: "1205", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "frost-silk-dancer", carryLevel: 95, label: "雪舞", modelId: "1321", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "thunder-chant-drake", carryLevel: 95, label: "蒲牢", modelId: "1670", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "pyre-warlord", carryLevel: 95, label: "烈焰战神", modelId: "1320", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "plume-gale-spirit", carryLevel: 105, label: "飞羽", modelId: "PlumeGaleSpirit", iconImage: "", referenceSources: [], statModifiers: { speed: 22, magicAttack: -35 }, skillId: "advanced-flight" },
  { speciesId: "frost-fox", carryLevel: 85, label: "九尾灵狐", modelId: "1270", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "stone-qilin", carryLevel: 65, label: "瑞兽", modelId: "mhxy-2041", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "mist-fox", carryLevel: 45, label: "狐精", modelId: "1145", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "jade-qilin", carryLevel: 85, label: "镇岳龙蜥", modelId: "4008", iconImage: "", referenceSources: [], statModifiers: { physicalDefense: 70 }, skillId: "advanced-shield-qi" },
  { speciesId: "ember-fox", carryLevel: 85, label: "赤炎童子", modelId: "4005", iconImage: "", referenceSources: [], statModifiers: { magicAttack: 45 }, skillId: "advanced-fire-absorption" },
];

const MARKET_CARD_INPUTS: readonly Omit<CardInput, "entityId" | "itemId" | "variant">[] = [
  { speciesId: "flying-winged-fairy", carryLevel: 65, label: "飞翼仙子", modelId: "1075", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "dragon-girl", carryLevel: 65, label: "龙女", modelId: "1110", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "butterfly-spirit", carryLevel: 65, label: "蝴蝶精灵", modelId: "mhxy-2011", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "heavenly-soldier", carryLevel: 65, label: "天庭卫士", modelId: "1185", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "flood-dragon", carryLevel: 65, label: "蛟龙", modelId: "1225", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "purple-gold-furnace", carryLevel: 65, label: "紫金炉", modelId: "4004", iconImage: "", referenceSources: [], statModifiers: { maxMp: 60 }, skillId: "meditation" },
  { speciesId: "fire-boar-rider", carryLevel: 75, label: "火猪骑士", modelId: "1705", iconImage: "", referenceSources: [], statModifiers: {} },
  { speciesId: "mountain-piercer", carryLevel: 75, label: "穿山甲", modelId: "1385", iconImage: "", referenceSources: [], statModifiers: {} },
];

/** Wild species without a same-named native card use a skill chosen by WEGO; same-named species take skills and attributes from the native item table. */
const WILD_CARD_SKILLS: Readonly<Record<string, SummonSkillId>> = {
  "immortal-dragon-cub": "advanced-flight",
  "sea-turtle": "defense",
  "sea-caterpillar": "advanced-reflection",
  "giant-frog": "wisdom-root",
  "wild-ghost": "night-combat",
  vampire: "lifesteal",
  "celestial-general": "advanced-strength",
  "white-bear": "advanced-defense",
};

/** Numbering wild cards by catalog index would collide with the already-shipped range starting at 20014; newly added wild species register free IDs here. */
const WILD_CARD_ENTITY_OFFSETS: Readonly<Record<string, number>> = {
  // Original ID fixed after the ruishou species was removed.
  "wild-phoenix": 8,
  "night-rakshasa": 9,
  vampire: 10,
  // Original ID fixed after the old guijiang was removed, so later card IDs do not shift forward.
  "jianhun": 12,
  "celestial-general": 13,
  "white-bear": 32,
  "flying-thief": 33,
  "cat-woman": 34,
  pinecone: 36,
  yiling: 37,
  miaoyin: 38,
  lingmo: 39,
  impermanence: 41,
  "sea-patrol-octopus": 42,
  "shadow-guard": 43,
  "tiger-strength-immortal": 44,
  "greedy-wolf": 45,
  "puppet-master": 46,
};

function generatedCard(input: Omit<CardInput, "entityId" | "itemId" | "variant">, index: number): TransformationCardDefinition {
  return card({
    ...input,
    entityId: NEW_CARD_ENTITY_BASE + index,
    itemId: `transform_summon_${input.speciesId.replaceAll("-", "_")}`,
    variant: "normal",
  });
}

/** Shipped card entity IDs must not change with catalog array order; new species may only be appended to the free range. */
const INITIAL_CARD_ENTITY_IDS: Readonly<Record<string, number>> = {
  "divine-dragon": 20_014,
  "frost-silk-dancer": 20_015,
  "thunder-chant-drake": 20_016,
  "pyre-warlord": 20_017,
  "stone-qilin": 20_018,
  "mist-fox": 20_019,
  "jade-qilin": 20_020,
  "ember-fox": 20_021,
  // 20014 to 20030 are already taken, so the divine beast dragon horse must use a new free ID.
  "yaoyun-tianju": 20_031,
  "native-special-3009": 20_047,
};

/** Wild species whose shipped card takes its skill from the native table; every other native card is generated from the table below. */
const SHIPPED_NATIVE_WILD_CARD_SPECIES = new Set([
  "woodland-fox", "mountain-spirit", "wild-phoenix", "night-rakshasa", "jianhun", "flying-thief", "cat-woman", "pinecone",
  "yiling", "miaoyin", "lingmo", "impermanence", "sea-patrol-octopus", "shadow-guard", "tiger-strength-immortal",
  "greedy-wolf", "puppet-master",
]);

const WILD_CARDS: readonly TransformationCardDefinition[] = Object.values(WILD_SPECIES).flatMap((species, index) => {
  // Species shared by the wild list and the starting collection keep the already-shipped starting card; no second card is generated.
  if (INITIAL_CARD_ENTITY_IDS[species.id] !== undefined) return [];
  const skillId = WILD_CARD_SKILLS[species.id];
  // Only already-shipped wild cards are built here, so their entity and item IDs never move.
  if (!skillId && !SHIPPED_NATIVE_WILD_CARD_SPECIES.has(species.id)) return [];
  return [generatedCard({
    speciesId: species.id,
    carryLevel: species.carryLevel,
    label: species.name,
    modelId: species.modelId,
    iconImage: "",
    referenceSources: [],
    statModifiers: {},
    ...(skillId ? { skillId } : {}),
  }, WILD_CARD_ENTITY_OFFSETS[species.id] ?? index)];
});

const INITIAL_CARDS: readonly TransformationCardDefinition[] = INITIAL_CARD_INPUTS
  .filter((input) => INITIAL_CARD_ENTITY_IDS[input.speciesId] !== undefined)
  .map((input) => generatedCard(input, INITIAL_CARD_ENTITY_IDS[input.speciesId] - NEW_CARD_ENTITY_BASE));
/** Merchant guild card entity IDs are already shipped; removing a species must not shift later card IDs forward. */
const MARKET_CARD_ENTITY_IDS: Readonly<Record<string, number>> = {
  "flying-winged-fairy": 20_022,
  "dragon-girl": 20_023,
  "butterfly-spirit": 20_024,
  "heavenly-soldier": 20_026,
  "flood-dragon": 20_027,
  "purple-gold-furnace": 20_028,
  "fire-boar-rider": 20_029,
  "mountain-piercer": 20_030,
};
const MARKET_CARDS: readonly TransformationCardDefinition[] = MARKET_CARD_INPUTS
  .map((input) => generatedCard(input, MARKET_CARD_ENTITY_IDS[input.speciesId] - NEW_CARD_ENTITY_BASE));

/** Entity IDs of native mutant cards; the nine-tailed fox keeps the already-shipped 10015. */
const MUTATED_CARD_ENTITY_IDS: Readonly<Record<string, number>> = {
  "thunder-chant-drake": 20_100, "void-plate-knight": 20_101, "woodland-fox": 20_102, "mist-fox": 20_103,
  "mountain-spirit": 20_104, "wild-phoenix": 20_105, "night-rakshasa": 20_106, "flying-thief": 20_107,
  "cat-woman": 20_108, pinecone: 20_109, yiling: 20_110, miaoyin: 20_111,
  lingmo: 20_112, "frost-silk-dancer": 20_113, "pyre-warlord": 20_114, "stone-qilin": 20_115,
  "flying-winged-fairy": 20_116, "dragon-girl": 20_117, "butterfly-spirit": 20_118, "heavenly-soldier": 20_119,
  "flood-dragon": 20_120, "fire-boar-rider": 20_121, "mountain-piercer": 20_122, impermanence: 20_123,
  "sea-patrol-octopus": 20_124, "shadow-guard": 20_125, "tiger-strength-immortal": 20_126, "greedy-wolf": 20_127, "puppet-master": 20_128,
};

const NORMAL_CARDS = [...OLD_CARDS, ...WILD_CARDS, ...INITIAL_CARDS, ...MARKET_CARDS].filter(entry => entry.variant === "normal");
const MUTATED_CARDS: readonly TransformationCardDefinition[] = Object.entries(MUTATED_CARD_ENTITY_IDS).map(([speciesId, entityId]) => {
  const normal = NORMAL_CARDS.find(entry => entry.speciesId === speciesId);
  if (!normal) throw new Error(`变异卡缺少同物种普通卡：${speciesId}`);
  return card({
    entityId,
    itemId: `transform_summon_${speciesId.replaceAll("-", "_")}_mutated`,
    speciesId,
    carryLevel: normal.carryLevel,
    label: `${normal.label}·变异`,
    referenceSources: [],
    modelId: normal.modelId,
    iconImage: "",
    variant: "mutated",
    statModifiers: {},
  });
});

const SHIPPED_CARDS: readonly TransformationCardDefinition[] = [
  ...OLD_CARDS,
  ...WILD_CARDS,
  ...INITIAL_CARDS,
  ...MARKET_CARDS,
  ...MUTATED_CARDS,
];

const NATIVE_CARD_ENTITY_BASE = 30_000;

/** Native cards no shipped card covers; item IDs always use the normal card's native ID so icons can be mapped by it. */
const GENERATED_NATIVE_CARDS: readonly TransformationCardDefinition[] = Object.entries(NATIVE_CARD_TEXT).flatMap(([name, entry]) => {
  const shipped = SHIPPED_CARDS.find(existing => cardName(existing.label) === name);
  return (["normal", "mutated"] as const).flatMap(variant => {
    const text = entry[variant];
    if (!text || SHIPPED_CARDS.some(existing => cardName(existing.label) === name && existing.variant === variant)) return [];
    return [card({
      entityId: NATIVE_CARD_ENTITY_BASE + text[0],
      itemId: `transform_native_${entry.normal[0]}${variant === "mutated" ? "_mutated" : ""}`,
      speciesId: shipped?.speciesId ?? entry.speciesId ?? `native-card-${entry.modelId}`,
      carryLevel: shipped?.carryLevel ?? entry.carryLevel,
      label: variant === "mutated" ? `${name}变身卡·变异` : name,
      referenceSources: [],
      modelId: shipped?.modelId ?? entry.modelId,
      iconImage: "",
      variant,
      statModifiers: {},
    })];
  });
});

/** Shipped cards plus every remaining card of the reference item table. */
export const TRANSFORMATION_CARDS: readonly TransformationCardDefinition[] = [...SHIPPED_CARDS, ...GENERATED_NATIVE_CARDS];

const NATIVE_CARD_SPECIES = new Set(TRANSFORMATION_CARDS.filter(entry => entry.nativeItemId !== undefined).map(entry => entry.speciesId));

/** Native cards are always playable; WEGO-made cards follow whether their summon species is open. */
export function isPlayableTransformationSpecies(speciesId: string): boolean {
  return NATIVE_CARD_SPECIES.has(speciesId) || isPlayableSummonSpecies(speciesId);
}

/** The full definitions are kept for existing bag records; rewards, preparation and battle use only playable cards. */
export const PLAYABLE_TRANSFORMATION_CARDS = TRANSFORMATION_CARDS.filter(card => isPlayableTransformationSpecies(card.speciesId));
const PLAYABLE_NORMAL_CARDS = PLAYABLE_TRANSFORMATION_CARDS.filter(card => card.variant === "normal");

const CARDS_BY_SPECIES = new Map<string, TransformationCardDefinition[]>();
for (const definition of TRANSFORMATION_CARDS) {
  const cards = CARDS_BY_SPECIES.get(definition.speciesId) ?? [];
  cards.push(definition);
  CARDS_BY_SPECIES.set(definition.speciesId, cards);
}

export function transformationCardsForSpecies(speciesId: string): TransformationCardDefinition[] {
  return (CARDS_BY_SPECIES.get(speciesId) ?? []).map((definition) => structuredClone(definition));
}

export const TRANSFORMATION_CARD_MUTATION_CHANCE = 0.02;

/** Drops first draw a normal card; if the species has a mutant card, it upgrades to the mutant card at 2%. */
export function rollTransformationCardDrop(random: () => number): TransformationCardDefinition {
  const normal = PLAYABLE_NORMAL_CARDS[Math.floor(random() * PLAYABLE_NORMAL_CARDS.length)]!;
  if (random() >= TRANSFORMATION_CARD_MUTATION_CHANCE) return normal;
  return PLAYABLE_TRANSFORMATION_CARDS.find(entry => entry.speciesId === normal.speciesId && entry.variant === "mutated") ?? normal;
}

/**
 * Writes the card's implemented passive into the hero battle panel.
 * Other skill effects are still read by the battle resolver from HeroUnit.skillIds, so no separate card rule set is built.
 */
export function applyTransformationSkillStats(
  baseStats: BaseStats,
  skillIds: readonly string[],
  level: number,
): BaseStats {
  const result = { ...baseStats };
  const has = (id: string) => skillIds.includes(id);
  const add = (key: keyof BaseStats, amount: number) => {
    result[key] = Math.max(0, (result[key] ?? 0) + amount) as never;
  };
  const addWithDefault = (key: keyof BaseStats, defaultValue: number, amount: number) => {
    result[key] = Math.max(0, (result[key] ?? defaultValue) + amount) as never;
  };
  const speedMultiplierBps = has("advanced-flight") ? 11_000
    : has("flight") ? 10_500
      : has("advanced-agility") ? 12_000
        : has("agility") ? 11_000
          : 10_000;
  const witBps = has("advanced-wit") || has("wit") ? 500 : 0;
  if (speedMultiplierBps + witBps !== 10_000) result.speed = Math.floor(result.speed * (speedMultiplierBps + witBps) / 10_000);
  // Sluggish: speed minus level x 0.6, then a further 20% off, as on the summon panel.
  if (has("sluggish")) result.speed = Math.max(1, Math.floor(Math.max(1, result.speed - Math.floor(level * 0.6)) * 0.8));

  if (has("advanced-flight")) {
    add("physicalDodgeRateBps", 1_000);
    addWithDefault("physicalHitRateBps", 10_000, 1_500);
  } else if (has("flight")) {
    add("physicalDodgeRateBps", 500);
    addWithDefault("physicalHitRateBps", 10_000, 1_000);
  }
  if (has("advanced-perception")) addWithDefault("physicalHitRateBps", 10_000, 500);
  if (has("advanced-precision") || has("precision")) {
    addWithDefault("physicalHitRateBps", 10_000, has("advanced-precision") ? 4_000 : 2_000);
    addWithDefault("magicHitRateBps", 10_000, has("advanced-precision") ? 1_500 : 1_000);
  }
  if (has("advanced-nimble")) add("physicalDodgeRateBps", 1_500);
  else if (has("nimble")) add("physicalDodgeRateBps", 1_000);
  if (has("advanced-luck")) add("magicDodgeRateBps", 500);
  if (has("advanced-self-healing")) add("healingReceivedBps", 3_000);
  else if (has("self-healing")) add("healingReceivedBps", 2_000);
  if (has("advanced-critical")) add("physicalCriticalChanceBps", 2_000);
  else if (has("critical")) add("physicalCriticalChanceBps", 1_000);
  const strengthAttack = has("advanced-strength") ? Math.floor(level * 0.8) : has("strength") ? Math.floor(level * 0.6) : 0;
  if (strengthAttack > 0) Object.assign(result, withPhysicalAttack(result, result.physicalAttack + strengthAttack));
  const defenseMultiplier = has("advanced-defense") ? 1.2 : has("defense") ? 0.8 : 0;
  if (defenseMultiplier > 0) add("physicalDefense", Math.floor(level * defenseMultiplier));

  const absorptionStats: Array<[string, keyof BaseStats]> = [
    ["water-absorption", "waterAbsorbChanceBps"],
    ["fire-absorption", "fireAbsorbChanceBps"],
    ["earth-absorption", "earthAbsorbChanceBps"],
    ["thunder-absorption", "thunderAbsorbChanceBps"],
  ];
  for (const [skillId, stat] of absorptionStats) {
    if (has(`advanced-${skillId}`) || has(skillId)) add(stat, SUMMON_SKILL.elementAbsorbChanceBps);
  }
  return result;
}

export interface ActiveTransformationSnapshot extends TransformationCardDefinition {
  expiresAtMs: number;
}

export function transformationCardText(card: TransformationCardDefinition): string {
  const modifiers = [
    ...Object.entries(card.statModifiers)
      .map(([key, amount]) => `${statLabels[key as keyof BaseStats] ?? key}${formatModifier(key, amount ?? 0)}`),
    ...Object.entries(card.statPercentBps ?? {})
      .map(([key, bps]) => `${statLabels[key as keyof BaseStats] ?? key}${bps > 0 ? "+" : ""}${bps / 100}%`),
  ].join("、");
  return [
    `记有召唤兽造型的神奇卡片，可改变人物造型并获得对应效果。`,
    `【卡片等级】${card.tier}级${card.variant === "mutated" ? "变异" : "普通"}卡`,
    `【附带技能】${card.skillId ? `${card.skillName}：${card.skillDescription}` : "无"}`,
    `【属性影响】${modifiers || "无"}`,
    `【使用次数】每张${card.maxUses}次，每次持续${card.durationShichen * 2.5}分钟`,
    `【使用方法】右键选择角色变身或卡片合成，只能在战斗外使用`,
    `【卡片合成】消耗其他变身卡合成附加属性，详见卡片合成面板`,
  ].join("\n");
}

const statLabels: Partial<Record<keyof BaseStats, string>> = {
  maxHp: "气血上限",
  physicalCriticalChanceBps: "物理必杀几率",
  physicalHitRateBps: "物理命中率",
  physicalDodgeRateBps: "物理躲避率",
  physicalAttack: "攻击",
  speed: "速度",
  magicAttack: "灵力",
  physicalDefense: "物防",
  magicDefense: "法防",
  maxMp: "魔法上限",
  magicDodgeRateBps: "法术躲避率",
  healingReceivedBps: "受到治疗效果",
  waterAbsorbChanceBps: "水系吸收几率",
  fireAbsorbChanceBps: "火系吸收几率",
  thunderAbsorbChanceBps: "雷系吸收几率",
  earthAbsorbChanceBps: "土系吸收几率",
};

function formatModifier(key: string, amount: number): string {
  if (key.endsWith("ChanceBps")) return `${amount > 0 ? "+" : ""}${amount / 100}%`;
  return `${amount > 0 ? "+" : ""}${amount}`;
}
