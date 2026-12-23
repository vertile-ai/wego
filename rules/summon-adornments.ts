import { DIVINE_BEAST_ADVANCE_GROWTH, DIVINE_BEASTS, IMMORTAL_BEASTS, JIUXIAO_FRAGMENT_GROWTH, QINGTIAN_ADVANCE_GROWTH, QINGTIAN_SPECIES_ID } from "./divine-beasts";
import type { PlayerRealm } from "./world/experience-curve";

/**
 * Summon adornments: per native rules they only change appearance and add aptitude, cannot be removed once worn, and are cleared by pet washing.
 * Basis (reference client data):
 * - Normal adornment: +20 to each of the five aptitudes and their caps (iAddGem in 32318.CPetDecorateDlg.UpdateCanUseState).
 * - A special adornment requires a normal one first, then adds: divine beast, Tianpeng, Qingtian, immortal beast 30; Huli, Hanshan 15 (by the 02269 categories).
 * - Items: divine beasts share the divine beast adornment; Tianpeng, Hudaoke and Qingtian share the rare pet adornment; every other species has its own "<species> adornment".
 * WEGO setting: they are sold for silver at the trade center; special adornments are a generic item, and immortal beasts get a separate immortal beast adornment.
 */

export type SummonAdornmentTier = 1 | 2;

export const DIVINE_BEAST_ADORNMENT_ITEM_ID = "divine_beast_adornment";
export const RARE_PET_ADORNMENT_ITEM_ID = "rare_pet_adornment";
export const IMMORTAL_BEAST_ADORNMENT_ITEM_ID = "immortal_beast_adornment";
export const SPECIAL_ADORNMENT_ITEM_ID = "special_adornment";
export const DIVINE_BEAST_SPECIAL_ADORNMENT_ITEM_ID = "divine_beast_special_adornment";
export const IMMORTAL_BEAST_SPECIAL_ADORNMENT_ITEM_ID = "immortal_beast_special_adornment";

/** Normal adornment aptitude bonus (per aptitude, including the cap). */
export const NORMAL_ADORNMENT_APTITUDE_BONUS = 20;

/**
 * Native silver-coin trade center minimum sale price per "pet adornment" tier (iMinPrice in 02362), by the tier of the species adornment.
 * Star sand is 800 in the same table and WEGO's trade center prices it at 4000 silver; adornments convert to silver at the same ratio.
 */
const NATIVE_TIER_COIN: Readonly<Record<string, number>> = {
  "65": 4_922, "75": 8_385, "85": 14_225, "95": 19_915, "105": 26_885, "115": 36_300, "飞升": 61_347,
};
const NATIVE_STAR_SAND_COIN = 800;
const STAR_SAND_SILVER = 4_000;
const coinToSilver = (coin: number): number => Math.round(coin * STAR_SAND_SILVER / NATIVE_STAR_SAND_COIN);

export interface SummonAdornmentItem {
  id: string;
  /** WEGO item id: native ids collide with existing WEGO items, so all live in the 17000 range. */
  entityId: number;
  /** Native item id; undefined for the immortal beast adornment, generic special adornment and immortal beast special adornment, which have no native counterpart. */
  nativeItemId?: number;
  label: string;
  /** Base trade center buy price (silver). */
  price: number;
  special: boolean;
  /** Applicability text, written into the item description. */
  appliesTo: string;
}

/** Species normal adornments: [model, native item id, species name, native tier]. Tiers follow the native trade table; Wenlong is not in it and takes the tier for WEGO battle level 105. */
const SPECIES_ADORNMENTS: readonly [string, number, string, string][] = [
  ["1075", 15033, "飞翼仙子", "65"], ["1110", 15034, "龙女", "65"], ["1170", 15035, "蝴蝶精灵", "65"],
  ["1175", 15036, "瑞兽", "65"], ["1185", 15037, "天庭卫士", "65"], ["1225", 15039, "蛟龙", "65"], ["4004", 15121, "紫金炉", "65"],
  ["1385", 15063, "穿山甲", "75"], ["1390", 15064, "松果", "75"], ["1395", 15065, "海象", "75"],
  ["1405", 15066, "大嘴鸟", "75"], ["1705", 15126, "火猪骑士", "75"],
  ["1285", 15046, "罗刹女", "85"], ["1235", 15047, "金刚狼", "85"], ["1270", 15048, "九尾灵狐", "85"],
  ["4008", 15120, "镇岳龙蜥", "85"], ["4005", 15122, "赤炎童子", "85"],
  ["1205", 15049, "死亡骑士", "95"], ["1320", 15052, "烈焰战神", "95"], ["1321", 15080, "雪舞", "95"],
  ["1585", 15087, "弈灵", "95"], ["1670", 15104, "蒲牢", "95"], ["1710", 15115, "建木仙", "95"], ["1791", 15127, "瑶光", "95"],
  ["1335", 15054, "九头鸟", "105"], ["1330", 15056, "火凤灵", "105"], ["1360", 15057, "巡海章鱼", "105"],
  ["1590", 15088, "妙音", "105"], ["1783", 15123, "飞羽", "105"], ["1685", 15107, "文龙", "105"],
  ["1345", 15059, "深渊海马", "115"], ["1350", 15060, "龙虾骑士", "115"], ["1375", 15062, "月影兔", "115"],
  ["1535", 15082, "影卫", "115"], ["1675", 15105, "长琴", "115"],
  ["1530", 15081, "贪狼", "飞升"], ["1595", 15089, "灵墨", "飞升"], ["1610", 15092, "偃师", "飞升"], ["1789", 15128, "墨虎", "飞升"],
  ["1625", 15095, "虎力", "飞升"], ["1788", 15129, "撼山", "飞升"],
];

/** Special summons the native rare pet adornment applies to (TESHUPET in GetDescCost). */
const RARE_PET_MODELS = new Set(["1580", "1782", "3027"]);

const ADORNMENT_ITEMS: readonly Omit<SummonAdornmentItem, "entityId">[] = [
  ...SPECIES_ADORNMENTS.map(([model, entityId, name, tier]): Omit<SummonAdornmentItem, "entityId"> => ({
    id: `summon_adornment_${model}`, nativeItemId: entityId, label: `${name}饰物`, price: coinToSilver(NATIVE_TIER_COIN[tier]!),
    special: false, appliesTo: name,
  })),
  { id: DIVINE_BEAST_ADORNMENT_ITEM_ID, nativeItemId: 15100, label: "神兽饰物", price: 400_000, special: false, appliesTo: "全部神兽（擎天除外）" },
  // The native rare pet adornment is sold in the cash shop with no silver-coin price; priced at the top species adornment tier.
  { id: RARE_PET_ADORNMENT_ITEM_ID, nativeItemId: 15041, label: "珍稀宠饰物", price: coinToSilver(NATIVE_TIER_COIN["飞升"]!), special: false, appliesTo: "天蓬、虎刀客、擎天" },
  // Native immortal beasts spend currency directly to wear one, with no item.
  { id: IMMORTAL_BEAST_ADORNMENT_ITEM_ID, label: "仙兽饰物", price: 800_000, special: false, appliesTo: "仙兽" },
  { id: SPECIAL_ADORNMENT_ITEM_ID, label: "特殊饰物", price: 40_000, special: true, appliesTo: "天蓬、擎天、虎力、撼山" },
  { id: DIVINE_BEAST_SPECIAL_ADORNMENT_ITEM_ID, nativeItemId: 15103, label: "神兽特殊饰物", price: Math.round(800_000 / 3), special: true, appliesTo: "全部神兽（擎天除外）" },
  { id: IMMORTAL_BEAST_SPECIAL_ADORNMENT_ITEM_ID, label: "仙兽特殊饰物", price: Math.round(1_600_000 / 3), special: true, appliesTo: "仙兽" },
];

export const SUMMON_ADORNMENT_ITEMS: readonly SummonAdornmentItem[] = ADORNMENT_ITEMS.map((item, index) => ({ ...item, entityId: 17_001 + index }));

/** Butterfly spirit and Ruishou are retired: adornment definitions stay for existing inventory records and item ids, no longer sold or dropped. */
const RETIRED_ADORNMENT_IDS = new Set(["summon_adornment_1170", "summon_adornment_1175"]);
export const OBTAINABLE_SUMMON_ADORNMENT_ITEMS = SUMMON_ADORNMENT_ITEMS.filter(item => !RETIRED_ADORNMENT_IDS.has(item.id));

const ITEM_BY_ID = new Map(SUMMON_ADORNMENT_ITEMS.map(item => [item.id, item]));

export function summonAdornmentItem(itemId: string): SummonAdornmentItem | undefined {
  return ITEM_BY_ID.get(itemId);
}

interface SpecialAdornmentRule { itemId: string; aptitudeBonus: number; minimumCharacterLevel: number; growthBonus: number; requiredRealm?: PlayerRealm }

export interface SummonAdornmentRule {
  normalItemId: string;
  /** When a special adornment can be worn, gives the item and extra bonus; growthBonus is the growth increase on wearing. */
  special?: SpecialAdornmentRule;
  normalAptitudeBonus: number;
}

const DIVINE_MODELS = new Set(DIVINE_BEASTS.filter(beast => beast.speciesId !== QINGTIAN_SPECIES_ID).map(beast => beast.modelId));
const IMMORTAL_MODELS = new Set(IMMORTAL_BEASTS.map(beast => beast.modelId));
const SPECIES_MODELS = new Set(SPECIES_ADORNMENTS.map(([model]) => model));

/**
 * Special adornments: natively Tianpeng requires character level 105, Huli and Hanshan require ascended level 144 with one star (WEGO has no stars, so only ascended and level 144 are checked). Others require 30.
 * Tianpeng, Qingtian and divine beasts also raise growth; the native values are unconfirmed. WEGO setting: one step up the WEGO growth tiers, the same increase as advancement or Jiuxiao fragments.
 */
const SPECIAL_RULES: Readonly<Record<string, SpecialAdornmentRule>> = {
  "1580": { itemId: SPECIAL_ADORNMENT_ITEM_ID, aptitudeBonus: 30, minimumCharacterLevel: 105, growthBonus: JIUXIAO_FRAGMENT_GROWTH },
  "3027": { itemId: SPECIAL_ADORNMENT_ITEM_ID, aptitudeBonus: 30, minimumCharacterLevel: 30, growthBonus: QINGTIAN_ADVANCE_GROWTH },
  "1625": { itemId: SPECIAL_ADORNMENT_ITEM_ID, aptitudeBonus: 15, minimumCharacterLevel: 144, growthBonus: 0, requiredRealm: "ascended" },
  "1788": { itemId: SPECIAL_ADORNMENT_ITEM_ID, aptitudeBonus: 15, minimumCharacterLevel: 144, growthBonus: 0, requiredRealm: "ascended" },
};

/** Adornment rule by the summon's base model; undefined for models that cannot wear adornments. */
export function summonAdornmentRuleOf(modelId: string): SummonAdornmentRule | undefined {
  const base = { normalAptitudeBonus: NORMAL_ADORNMENT_APTITUDE_BONUS };
  if (DIVINE_MODELS.has(modelId)) {
    return { ...base, normalItemId: DIVINE_BEAST_ADORNMENT_ITEM_ID,
      special: { itemId: DIVINE_BEAST_SPECIAL_ADORNMENT_ITEM_ID, aptitudeBonus: 30, minimumCharacterLevel: 30, growthBonus: DIVINE_BEAST_ADVANCE_GROWTH } };
  }
  if (IMMORTAL_MODELS.has(modelId)) {
    return { ...base, normalItemId: IMMORTAL_BEAST_ADORNMENT_ITEM_ID,
      special: { itemId: IMMORTAL_BEAST_SPECIAL_ADORNMENT_ITEM_ID, aptitudeBonus: 30, minimumCharacterLevel: 30, growthBonus: 0 } };
  }
  const normalItemId = RARE_PET_MODELS.has(modelId) ? RARE_PET_ADORNMENT_ITEM_ID
    : SPECIES_MODELS.has(modelId) ? `summon_adornment_${modelId}` : undefined;
  if (!normalItemId) return undefined;
  return { ...base, normalItemId, ...(SPECIAL_RULES[modelId] ? { special: SPECIAL_RULES[modelId] } : {}) };
}

/** Per-aptitude bonus from the currently worn adornment. */
export function summonAdornmentAptitudeBonus(modelId: string, adornment: SummonAdornmentTier | undefined): number {
  const rule = adornment ? summonAdornmentRuleOf(modelId) : undefined;
  if (!rule) return 0;
  return rule.normalAptitudeBonus + (adornment === 2 ? rule.special?.aptitudeBonus ?? 0 : 0);
}
