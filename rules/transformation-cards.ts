import { NATIVE_WILD_SPECIES } from "./native-wild-species";
import { withPhysicalAttack, type AttributeId } from "./build";
import type { BaseStats } from "./types";
import { SUMMON_SKILL } from "./summon-skill-constants";
import { SINGLE_SPELL_ALIASES, SUMMON_SKILL_CATALOG, type SummonSkillId } from "./summon-skill-catalog";
import { WILD_SPECIES } from "./world/wild-encounters";
import { isPlayableSummonSpecies } from "./summons";
import { PlayerError } from "../player-error";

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
  /** WEGO item entity ID; old cards keep 10014 to 10020, new cards start at 20000. */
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
}

type TransformationPercentStat = "maxHp" | "physicalAttack" | "physicalDefense" | "speed" | "magicAttack";

const NEW_CARD_ENTITY_BASE = 20_000;

type CardInput = Omit<TransformationCardDefinition, "skillName" | "skillDescription" | "tier" | "maxUses" | "durationShichen" | "customization" | "selection" | "attributeBonuses" | "statPercentBps">;

/** Attribute names in the native description and their panel fields; "attack" and "HP" are alternate names of the same field. */
const NATIVE_STAT_KEYS: Readonly<Record<string, TransformationPercentStat>> = {
  气血上限: "maxHp", 气血: "maxHp", 防御: "physicalDefense", 速度: "speed", 攻击力: "physicalAttack", 攻击: "physicalAttack", 灵力: "magicAttack",
};

/** [native item ID, attached skill, attribute effect]; both text parts are copied from the reference client item table descriptions. */
type NativeCardText = readonly [number, string, string];

/**
 * Transformation cards from the reference client item table (module 01393) that share a name with a WEGO species.
 * Includes species that have both a normal and a mutant card natively, plus the divine beast jade rabbit, which
 * natively has only a normal card and is offered for player-vs-player battles; card level, uses and duration
 * still follow WEGO rules.
 */
const NATIVE_CARD_TEXT: Readonly<Record<string, { normal: NativeCardText; mutated?: NativeCardText }>> = {
  九尾灵狐: { normal: [12544, "高级感知", "防御-15%"], mutated: [12143, "高级感知", "防御-10%"] },
  蒲牢: { normal: [12784, "高级毒", "灵力-10%"], mutated: [12195, "高级毒", "无"] },
  死亡骑士: { normal: [12545, "高级反击", "速度-10%"], mutated: [12144, "高级反击", "速度-5%"] },
  狐精: { normal: [12524, "高级机智", "气血上限-5% 防御-5%"], mutated: [12124, "高级机智", "防御-5%"] },
  山精: { normal: [12517, "强力", "灵力-5%"], mutated: [12117, "强力", "无"] },
  凤凰: { normal: [12538, "高级慧根", "无"], mutated: [12138, "高级慧根", "灵力+20"] },
  罗刹女: { normal: [12542, "报复", "速度-5%"], mutated: [12141, "高级报复", "速度-5%"] },
  飞贼: { normal: [12507, "反击", "攻击力-10%"], mutated: [12107, "反击", "攻击力-5%"] },
  猫女: { normal: [12516, "感知", "防御-5%"], mutated: [12116, "感知", "无"] },
  松果: { normal: [12573, "高级偷袭", "气血上限-10%"], mutated: [12159, "高级偷袭", "气血上限-5%"] },
  弈灵: { normal: [12767, "高级感知", "防御-15%"], mutated: [12182, "高级感知", "防御-10%"] },
  妙音: { normal: [12768, "无", "速度+10% 灵力-10%"], mutated: [12183, "无", "速度+15% 灵力-5%"] },
  灵墨: { normal: [12769, "再生", "无"], mutated: [12184, "再生", "速度+20"] },
  雪舞: { normal: [12753, "无", "灵力+20"], mutated: [12175, "无", "防御+5%；灵力+20"] },
  烈焰战神: { normal: [12558, "必杀", "防御-5%"], mutated: [12147, "必杀", "无"] },
  瑞兽: { normal: [12536, "高级冥思", "速度-5%"], mutated: [12136, "高级冥思", "灵力+15"] },
  飞翼仙子: { normal: [12533, "飞行", "无"], mutated: [12133, "高级飞行", "灵力+20"] },
  龙女: { normal: [12534, "再生", "无"], mutated: [12134, "再生", "气血上限+5%"] },
  蝴蝶精灵: { normal: [12535, "高级法术波动", "防御-5%"], mutated: [12135, "高级法术波动", "无"] },
  天庭卫士: { normal: [12537, "高级防御", "灵力-5%"], mutated: [12137, "高级防御", "无"] },
  蛟龙: { normal: [12539, "高级震慑", "气血上限-10%"], mutated: [12139, "高级震慑", "气血上限-5%、防御-30"] },
  火猪骑士: { normal: [13708, "强力", "灵力-5%"], mutated: [12206, "强力", "无"] },
  穿山甲: { normal: [12572, "高级反震", "气血上限-5%"], mutated: [12158, "高级反震", "无"] },
  无常: { normal: [12532, "高级夜战", "防御-5%"], mutated: [12132, "高级夜战", "无"] },
  巡海章鱼: { normal: [12564, "高级夜战", "防御-5%"], mutated: [12152, "高级夜战", "无"] },
  影卫: { normal: [12756, "夜战", "无"], mutated: [12177, "高级夜战", "无"] },
  虎力: { normal: [12778, "高级夜战", "气血上限-5%"], mutated: [12190, "高级夜战", "无"] },
  贪狼: { normal: [12755, "审判", "无"], mutated: [12176, "审判", "速度+20"] },
  偃师: { normal: [12774, "审判", "无"], mutated: [12187, "审判", "防御+20"] },
  神兽玉兔: { normal: [12556, "高级审判", "防御-5%"] },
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
  };
}

export function transformationCardTier(carryLevel: number): 1 | 2 | 3 {
  return carryLevel <= 45 ? 1 : carryLevel <= 85 ? 2 : 3;
}

function card(input: CardInput): TransformationCardDefinition {
  const native = NATIVE_CARD_TEXT[input.label.replace(/变身卡(·变异)?$/, "")]?.[input.variant];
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

/** Converts the card's fixed and percentage modifiers into one fixed modifier; percentages use the pre-transformation panel as the base. */
export function transformationStatModifiers(
  definition: Pick<TransformationCardDefinition, "statModifiers" | "statPercentBps">,
  baseStats: BaseStats,
): Partial<BaseStats> {
  const result = { ...definition.statModifiers };
  for (const [key, bps] of Object.entries(definition.statPercentBps ?? {}) as Array<[TransformationPercentStat, number]>) {
    result[key] = (result[key] ?? 0) + Math.trunc(baseStats[key] * bps / 10_000);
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
    statModifiers: { magicDefense: 80, magicAttack: -15 },
    skillId: "advanced-perception",
  }),
];

/** Species in the starting collection. Only the minimal fields the card needs are stored here, to avoid a cycle with the summon store. */
const INITIAL_CARD_INPUTS: readonly Omit<CardInput, "entityId" | "itemId" | "variant">[] = [
  { speciesId: "biying-sheji", carryLevel: 0, label: "神兽青蛇", modelId: "EmeraldShadowNaga", iconImage: "", referenceSources: [], statModifiers: { magicDefense: 45 }, skillId: "advanced-perception" },
  { speciesId: "yaoyun-tianju", carryLevel: 0, label: "神兽龙马", modelId: "SolarCloudSteed", iconImage: "", referenceSources: [], statModifiers: { speed: 18 }, skillId: "advanced-spell-fluctuation" },
  { speciesId: "divine-dragon", carryLevel: 0, label: "神兽玉龙将", modelId: "DivineDragon", iconImage: "", referenceSources: [], statModifiers: { physicalAttack: 65 }, skillId: "advanced-agility" },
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
  "jianhun": "night-combat",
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

const NATIVE_WILD_CARD_SPECIES = new Set([
  "woodland-fox", "wild-phoenix", "impermanence",
  "sea-patrol-octopus", "shadow-guard", "tiger-strength-immortal", "greedy-wolf", "puppet-master",
]);

const WILD_CARDS: readonly TransformationCardDefinition[] = Object.values(WILD_SPECIES).flatMap((species, index) => {
  // Species shared by the wild list and the starting collection keep the already-shipped starting card; no second card is generated.
  if (INITIAL_CARD_ENTITY_IDS[species.id] !== undefined) return [];
  const skillId = WILD_CARD_SKILLS[species.id];
  // Only wild monsters are wired in this pass; the existing fox spirit and phoenix cards stay, and no new cards are issued from same-named native descriptions.
  // Wuchang, patrol octopus, shadow guard and huli carry native advanced night-battle cards; tanlang and yanshi carry judgment cards; these are common cards in physical player-vs-player battles.
  if (NATIVE_WILD_SPECIES[species.id] && !NATIVE_WILD_CARD_SPECIES.has(species.id)) return [];
  // Newly added wild species do not automatically get transformation cards; only entries with an existing card skill or native description are generated.
  if (!skillId && !NATIVE_CARD_TEXT[species.name]) return [];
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

/** Every species in the current codex has at least one normal card; same-named species that have a native mutant card also get a mutant card. */
export const TRANSFORMATION_CARDS: readonly TransformationCardDefinition[] = [
  ...OLD_CARDS,
  ...WILD_CARDS,
  ...INITIAL_CARDS,
  ...MARKET_CARDS,
  ...MUTATED_CARDS,
];

/** The ruishou and butterfly spirit summons are retired; their transformation cards stay, with appearances switched to the Fantasy Westward Journey ancient ruishou and butterfly fairy, effects unchanged. */
const RETIRED_SPECIES_WITH_CARDS = new Set(["stone-qilin", "butterfly-spirit"]);

export function isPlayableTransformationSpecies(speciesId: string): boolean {
  return isPlayableSummonSpecies(speciesId) || RETIRED_SPECIES_WITH_CARDS.has(speciesId);
}

/** The full definitions are kept for existing bag records; rewards, preparation and battle use only current native species. */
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
  if (speedMultiplierBps !== 10_000) result.speed = Math.floor(result.speed * speedMultiplierBps / 10_000);

  if (has("advanced-flight")) {
    add("physicalDodgeRateBps", 1_000);
    addWithDefault("physicalHitRateBps", 10_000, 1_500);
  } else if (has("flight")) {
    add("physicalDodgeRateBps", 500);
    addWithDefault("physicalHitRateBps", 10_000, 1_000);
  }
  if (has("advanced-perception")) addWithDefault("physicalHitRateBps", 10_000, 500);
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
