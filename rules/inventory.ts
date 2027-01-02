import { DEFAULT_FORMATION_ID, FORMATION_MORALE_MAX, FORMATION_SKILL_MAX_LEVEL, formationDescription, formations } from "./formations";
import { GUIXU_TASK_DURATION_MS, GUIXU_KINDS, GUIXU_MAX_STAR, GUIXU_MIN_LEVEL, guixuAffixText, guixuProofItemId, guixuProofLabel, guixuStarName } from "./guixu-catalog";
import { SPIRIT_MATERIALS } from "./spirits";
import { NATIVE_CHARACTER_QUALITY_LABELS, NATIVE_CHARACTERS, nativeCharacterQuality } from "./native-player-characters";
import { mhxyPartner } from "./mhxy-partners";
import { NATIVE_IDENTITY_UNLOCK_TOKEN_COST, NATIVE_TRAIT_MAX_TIER, NATIVE_TRAIT_TIER_TOKEN_COSTS } from "./native-character-traits";
import { equipmentMaterialItems } from "./equipment-shop";
import { EQUIPMENT_FORGE_CHARMS } from "./equipment-crafting";
import { DRAGON_SOUL_PACK_ITEMS } from "./dragon-tripod";
import { RUNE_ITEMS, RUNE_MATERIALS, RUNE_PACK_FRAGMENTS, RUNE_SEALED_FRAGMENTS, RUNE_SPIRIT_FRAGMENTS } from "./character-runes";
import { GUAXIANG, GUAXIANG_STONE_ITEM } from "./guaxiang";
import { SOUL_FRUIT_BASE_LIMIT } from "./summon-rules";
import { MHXY_SUMMON_SKILLS, MHXY_SUMMON_SKILLS_ENABLED, mhxySkillIds } from "./mhxy-summon-skills";
import { SUMMON_SKILL_CATALOG } from "./summon-skill-catalog";
import {
  NASCENT_SPIRIT_ADORNMENT_BONUS, NASCENT_SPIRIT_ADORNMENT_ITEM_ID, NASCENT_SPIRIT_ESSENCE_ITEM_ID, NASCENT_SPIRIT_FRUIT_GROWTH_STEP, NASCENT_SPIRIT_FRUIT_ITEM_ID,
  NASCENT_SPIRIT_GIFT, NASCENT_SPIRIT_GROWTH_CAP, NASCENT_SPIRIT_UNLOCK_LEVEL, NASCENT_SPIRIT_PROGRESSION_RULES, NASCENT_SPIRIT_YUANXIAO_ITEMS,
} from "./nascent-spirits";
import { SUMMON_RUNE_WASH_ITEM_ID } from "./summon-runes";
import { isPlayableSummonSpecies } from "./summons";
import { NORMAL_ADORNMENT_APTITUDE_BONUS, SUMMON_ADORNMENT_ITEMS } from "./summon-adornments";
import { DIVINE_BEASTS, JIUXIAO_FRAGMENT_GROWTH, JIUXIAO_FRAGMENT_ITEM_ID, JIUXIAO_FRAGMENT_MIN_LEVEL } from "./divine-beasts";
import { AFFIX_REROLL_STONE_ITEM_ID, EQUIPMENT_AFFIXES_ENABLED, MAX_STAR_STONE_LEVEL, starStoneItemId } from "./equipment-affixes";
import {
  SUMMON_EQUIPMENT_ITEM_IDS,
  SUMMON_TALISMAN_REFERENCE_SOURCE,
  summonEquipmentMaterialShop,
  cloneSummonEquipment,
  type SummonEquipment,
  type SummonEquipmentSlot,
} from "./summon-equipment";
import { TRANSFORMATION_CARDS, transformationCardText, type TransformationCardDefinition } from "./transformation-cards";
import { itemQuality } from "./item-quality";
import { PlayerError } from "../player-error";

export type InventoryCategory = "medicine" | "wine" | "equipment" | "material" | "transformation" | "quest";
export type TreasureMapKind = "normal" | "advanced";
/** Five treasures: one of each exchanges for one advanced treasure map. */
export const FIVE_TREASURE_ITEM_IDS: readonly string[] = ["dragon_scale", "phoenix_feather", "tiger_fang", "tortoise_shell", "mysterious_stone"];

export const EQUIPMENT_SET_FRAGMENT_ITEM_ID = "equipment_set_fragment";
/** Permanent teleport item granted at the end of the tutorial; holding it is required to use teleport points. */
export const TELEPORT_STONE_ITEM_ID = "teleport_stone";
/** Permanent pass item for the human race to enter Juchao through the Chaohu water gate. */
export const BISHUI_PEARL_ITEM_ID = "bishui_pearl";
/** Backpack capacity: 80 slots at first, +10 per expansion; the Nth expansion costs N bundles or the trade guild price of N bundles. */
export const INITIAL_INVENTORY_CAPACITY = 80;
export const INVENTORY_EXPANSION_SLOTS = 10;
export const INVENTORY_BUNDLE_ITEM_ID = "inventory_bundle";
export const INVENTORY_BUNDLE_PRICE = 6_000;
export const SUPER_GROWTH_FRUIT_ITEM_ID = "super_growth_fruit";
/** Beast-soul fruit and glutinous rice cake: a summon gains one random attribute point; see the beast-soul fruit cap in summon-rules.ts. */
export const SOUL_FRUIT_ITEM_ID = "soul_fruit";
export const GLUTINOUS_RICE_CAKE_ITEM_ID = "glutinous_rice_cake";
/** Protects one chosen skill from being replaced when using a skill book; one per skill book. */
export const GUSHEN_PILL_ITEM_ID = "gushen_pill";
/** Super gushen pill: protects a second skill when the same skill book already has one skill protected by a gushen pill; cannot be used alone. */
export const SUPER_GUSHEN_PILL_ITEM_ID = "super_gushen_pill";
/** Beast skill book: potential. Restores one random innate skill replaced by skill books. */
export const SUMMON_POTENTIAL_BOOK_ITEM_ID = "summon_skill_book_potential";
export const SHARK_MOUNT_ESSENCE_ITEM_ID = "shark_mount_essence";
export const MOUNT_FLIGHT_SCROLL_ITEM_ID = "mount_flight_scroll";
/** Divine beast source: one item per divine beast (suffix is the native id); redeems exactly that beast, never a three-way draw. */
export const DIVINE_BEAST_SOURCE_PREFIX = "divine_beast_source_";
export const IMMORTAL_BEAST_SOURCE_ITEM_ID = "immortal_beast_source";
/** Formation book: right click teaches the current leader (or a chosen character) the formation; each character keeps only one. */
export const FORMATION_BOOK_PREFIX = "formation_book_";
export const FORMATION_BOOK_PRICE = 12_000;
/** Hero bond: right click unlocks one random native hero not yet unlocked. */
export const CHARACTER_BOND_ITEM_ID = "character_bond_token";
/** Partner token: one per native hero, sanjie general, and Fantasy Westward Journey partner; right click raises that hero identity by one tier. */
export const PARTNER_TOKEN_PREFIX = "partner_token_";
export function partnerTokenItemId(characterId: string): string {
  return `${PARTNER_TOKEN_PREFIX}${characterId.replaceAll("-", "_")}`;
}
/** Formation skill manual: right click raises the formation skill of the current leader's (or a chosen character's) learned formation by 1 level. */
export const FORMATION_SKILL_BOOK_ITEM_ID = "formation_skill_book";
export const FORMATION_SKILL_BOOK_PRICE = 12_000;
export const EQUIPMENT_SET_FRAGMENT_PRICE = 8_000;
export const HIDDEN_WEAPON_ITEM_ID = "plum_blossom_dart";
export const HIDDEN_WEAPON_INITIAL_DURABILITY = 1000;
export const HIDDEN_WEAPON_REPAIR_COST = 5000;
export const HIDDEN_WEAPON_REPAIR_AMOUNT = 100;
export interface TreasureMapTarget {
  mapId: string;
  cell: readonly [number, number];
  /** Display name added to the bag view from the map grid; not persisted. */
  mapName?: string;
}
/** Fantasy Westward Journey style numeric quality; medicine with quality uses the quality formula. */
export type ItemQuality = number;
export type ItemMechanicsSource = "project-rule" | "reference-only" | "not-implemented";

/**
 * effect value = base + perQuality x quality + perTargetLevel x target level + perQualityLevel x quality x target level, rounded down.
 * Each term copies the quality and level coefficients of the reference client data medicine table
 * `DRUG_FORMULA`; only items with quality have terms that include quality.
 */
export interface ItemAmount {
  base: number;
  perQuality?: number;
  perTargetLevel?: number;
  perQualityLevel?: number;
}

/** seal: seal type; poison: poison type; attribute: attribute debuffs (attack, defense, speed down, and so on); alcohol: alcohol type (frenzy, snake gall defense down), which also clears alcohol resistance. */
export type MedicineCleanse = "seal" | "poison" | "attribute" | "alcohol";

export type CombatItemEffect =
  | { kind: "hidden-weapon"; baseDamage: number }
  | {
      kind: "medicine";
      /** Level-3 medicine triggers luhuo chunqing; saved with the effect in the item catalog. */
      tier?: 3;
      hp?: ItemAmount;
      injury?: ItemAmount;
      mp?: ItemAmount;
      /**
       * Usable only on a downed ally; revives and restores hp.
       * After revival, heals injury by the injury formula (guihunlu, jiuzhuan huanhundan).
       */
      revive?: true;
      cleanse?: MedicineCleanse;
    }
  | {
      /** Drinking: rage = rage formula (quality is the star level), then gives the drinker alcohol resistance; defenseDown is snake gall wine's defense down, frenzy is zuisheng mengsi's frenzy. */
      kind: "wine";
      rage: ItemAmount;
      defenseDown?: ItemAmount;
      frenzy?: true;
    };

export interface InventoryItemData {
  entityId: number;
  id: string;
  referenceName: string;
  label: string;
  category: InventoryCategory;
  description: string;
  referenceSources: string[];
  mechanicsSource: ItemMechanicsSource;
  stackable: boolean;
  uniqueInBag?: boolean;
  canStoreInWarehouse?: boolean;
  /** Most items stackable in one slot; unlimited by default. */
  maxStack?: number;
  iconIndex: number;
  iconImage?: string;
  qualityBearing?: boolean;
  combatUsable?: boolean;
  combatEffect?: CombatItemEffect;
  transformationCard?: TransformationCardDefinition;
  treasureMapKind?: TreasureMapKind;
}

export interface InventorySlot {
  itemId: string;
  quantity: number;
  remainingUses?: number;
  transformationSelection?: NonNullable<TransformationCardDefinition["selection"]>;
  quality?: ItemQuality;
  target?: TreasureMapTarget;
  /** A non-stackable generated summon-equipment instance carried by this slot. */
  summonEquipment?: SummonEquipment;
}

export interface InventoryState {
  slots: Array<InventorySlot | null>;
}

export interface InventorySummary {
  occupiedSlots: number;
  totalItems: number;
  categoryCounts: Record<InventoryCategory, number>;
}

export const BACKPACK_PAGE_SIZE = 48;
/** Maximum characters in a backpack page name; empty means the default "page N". */
export const BACKPACK_PAGE_NAME_MAX_LENGTH = 8;
/** Most backpack slots each group (hero plus summon) can enable per battle. */
export const COMBAT_CONSUMABLE_SLOT_COUNT = 10;

export const inventoryCategories: Array<{ id: InventoryCategory | "all"; label: string }> = [
  { id: "all", label: "全部" },
  { id: "medicine", label: "药品" },
  { id: "wine", label: "酒类" },
  { id: "equipment", label: "装备" },
  { id: "material", label: "材料" },
  { id: "transformation", label: "变身卡" },
  { id: "quest", label: "任务" },
];

/**
 * Normal goods seen in trade center screenshots without a progression effect implemented yet.
 * They enter the backpack as holdable, tradable catalog entries first; entries whose use is not
 * implemented are marked explicitly in mechanicsSource and the trade text, so the trade entry
 * never quietly extends progression rules.
 */
const TRADE_CENTER_REFERENCE_ITEMS: readonly InventoryItemData[] = [
  {
    entityId: 14000,
    id: "summon_skill_book_potential",
    referenceName: "魔兽要诀·潜能",
    label: "魔兽要诀·潜能",
    category: "material",
    description: "交易中心出售的兽诀\n【使用方法】在召唤兽面板选中宠物后使用，随机补回一个被打书顶掉的天生技能；若宠物身上有打书学来的技能，同时随机替换掉其中一个\n【注意事项】没有被顶掉的天生技能时不能使用，不消耗兽诀；神兽不能使用",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true, iconIndex: 8,
    iconImage: "res://assets/ui/trade-center/skill-scroll.tres",
  },
  ...[
    [14001, "trade_gem_red", "红宝石"],
    [14002, "trade_gem_yellow", "黄宝石"],
    [14003, "trade_gem_blue", "蓝宝石"],
    [14004, "trade_gem_green", "绿宝石"],
  ].map(([entityId, id, label]) => ({
    entityId: entityId as number,
    id: id as string,
    referenceName: label as string,
    label: label as string,
    category: "material" as const,
    description: "交易中心出售的宝石\n【注意事项】此颜色的镶嵌效果暂未开放",
    referenceSources: [], mechanicsSource: "not-implemented" as const,
    stackable: true, iconIndex: 5, iconImage: "res://assets/ui/trade-center/mystic-stone.tres",
  })),
  {
    entityId: 14020, id: "dragon_tripod", referenceName: "化龙鼎", label: "化龙鼎",
    category: "material", description: "旧版激活道具，已不再需要：玩家60级即可开启化龙鼎。",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true, iconIndex: 5,
    iconImage: "res://assets/ui/trade-center/dragon-cauldron.tres",
  },
  ...([[14042, "dragon_soul_pack", "龙魂包", "蕴含着大量龙魂的包裹"], [14043, "small_dragon_soul_pack", "小龙魂包", "蕴含着一定龙魂的包裹"]] as const).map(([entityId, id, label, lead]) => ({
    entityId, id, referenceName: label, label,
    category: "material" as const,
    description: `${lead}\n【用途】使用后可获得${DRAGON_SOUL_PACK_ITEMS[id]}龙魂\n【主要来源】盘龙镇柱\n【使用方法】右键点击，整组一次用完\n【注意事项】需要先开启化龙鼎才可以使用`,
    referenceSources: [], mechanicsSource: "project-rule" as const, stackable: true, iconIndex: 5,
    iconImage: "res://assets/ui/dragon-tripod/dragon-soul.webp",
  })),
  {
    entityId: 14022, id: "soul_wash_dew", referenceName: "洗髓露", label: "洗髓露",
    category: "medicine", description: "宠物相关材料\n【注意事项】洗髓效果暂未开放",
    referenceSources: [], mechanicsSource: "not-implemented", stackable: true, iconIndex: 8,
    iconImage: "res://assets/ui/trade-center/rebirth-pill.tres",
  },
  {
    entityId: 14023, id: "soul_wash_pill", referenceName: "洗髓丹", label: "洗髓丹",
    category: "medicine", description: "宠物相关材料\n【注意事项】洗髓效果暂未开放",
    referenceSources: [], mechanicsSource: "not-implemented", stackable: true, iconIndex: 8,
    iconImage: "res://assets/ui/trade-center/rebirth-pill.tres",
  },
  ...[1, 2, 3, 4, 5, 6].map((level, index) => ({
    entityId: 14024 + index,
    id: `linglong_flower_${level}`,
    referenceName: `${level}级玲珑花`,
    label: `${level}级玲珑花`,
    category: "material" as const,
    description: `源自仙界的奇花，晶莹剔透、华光四射\n【作用】从召唤兽面板选中变异召唤兽后使用，随机出两套新配色，与原方案三选一\n【适用范围】参战等级${["0～25", "35～55", "65～75", "85～95", "105～125", "135～145"][index]}级的变异召唤兽（不包括神兽、珍兽）`,
    referenceSources: [], mechanicsSource: "project-rule" as const,
    stackable: true, iconIndex: 5, iconImage: "res://assets/ui/trade-center/exquisite-flower.tres",
  })),
  // Summon adornments: in the reference client data, all normal adornment appearances point to 15000 (icon 315000) and special adornments to 15102 (icon 315102).
  ...SUMMON_ADORNMENT_ITEMS.map(item => ({
    entityId: item.entityId, id: item.id, referenceName: item.label, label: item.label, category: "material" as const,
    description: item.special
      ? `宠物的特殊饰物，用于改变宠物的造型、提高其各项资质\n【适用召唤兽】${item.appliesTo}\n【作用】从召唤兽面板选中已戴普通饰物的召唤兽后使用，换上特殊饰物外观，各项资质与资质上限再提高，加成见召唤兽面板\n【注意事项】须先戴普通饰物；戴上后不能取下，洗宠后饰物消失`
      : `宠物的饰物，用于改变宠物的造型、提高其各项资质\n【适用召唤兽】${item.appliesTo}\n【作用】从召唤兽面板选中后使用，换上饰物外观，各项资质与资质上限提高${NORMAL_ADORNMENT_APTITUDE_BONUS}点\n【注意事项】戴上后不能取下，洗宠后饰物消失`,
    referenceSources: item.nativeItemId ? [`原版物品 ${item.nativeItemId}`] : [], mechanicsSource: "project-rule" as const, stackable: true, iconIndex: 0,
    iconImage: `res://assets/items/trade-native/${item.special ? "315102" : "315000"}.webp`,
  })),
  {
    // Native item 30038; its appearance shares icon 310011 with the level-1 linglong flower.
    entityId: 30038, id: "rare_linglong_flower", referenceName: "珍稀玲珑花", label: "珍稀玲珑花",
    category: "material", description: "仙界玲珑花中的稀有品种，晶莹剔透、仙气萦绕\n【作用】从召唤兽面板选中神兽、珍兽或仙兽后使用，随机出两套新配色，与原方案三选一\n【注意事项】碧波仙子、玄武、虎女不能染色；仙兽染色一次消耗两个",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true, iconIndex: 5,
    iconImage: "res://assets/ui/trade-center/exquisite-flower.tres",
  },
  ...[
    [14030, "baihua_dew", "百花露", "flower-dew"],
    [14031, "rainbow_crystal", "虹彩", "rainbow-silk"],
    [14032, "dragon_scale", "龙鳞", "dragon-scale"],
    [14033, "phoenix_feather", "凤羽", "phoenix-feather"],
    [14034, "tiger_fang", "虎牙", "tiger-fang"],
    [14035, "tortoise_shell", "龟背", "turtle-shell"],
    [14036, "mysterious_stone", "玄机石", "mystic-stone"],
    [14037, "cultivation_pill", "修炼丹", "cultivation-pill"],
    [14039, "character_experience_insight", "人物经验心得", "skill-scroll"],
    [14040, "qiong_jade", "穹玉", "moon-jade"],
    [14041, "condensed_moonstone", "凝月石", "moon-jade"],
  ].map(([entityId, id, label, icon]) => ({
    entityId: entityId as number,
    id: id as string,
    referenceName: label as string,
    label: label as string,
    category: "material" as const,
    description: id === "qiong_jade" ? "学习星穹节点及升级共鸣之力时消耗的材料。"
      : id === "rainbow_crystal" ? "梦幻伙伴的染色材料\n【使用方法】领队为梦幻伙伴时，到长安染色师处选择“我要染色”，逐个部位挑选配色；每改动一个部位消耗10个虹彩"
      : FIVE_TREASURE_ITEM_IDS.includes(id as string) ? "五宝之一\n【使用方法】龙鳞、凤羽、虎牙、龟背、玄机石各一个，右键任意一件兑换一张高级藏宝图"
      : id === "cultivation_pill" ? "在修炼界面使用，每颗为所选人物修炼或宠物修炼增加 150 点修炼经验；不限每日使用数量。"
        : "交易中心出售的材料\n【注意事项】对应的养成或兑换效果暂未开放",
    referenceSources: [],
    mechanicsSource: id === "qiong_jade" || id === "rainbow_crystal" || id === "cultivation_pill" || FIVE_TREASURE_ITEM_IDS.includes(id as string) ? "project-rule" as const : "not-implemented" as const,
    stackable: true, iconIndex: 5, iconImage: `res://assets/ui/trade-center/${icon as string}.tres`,
  })),
];

const XYQ_THIRD_TIER_SOURCES = [
  "https://xyq.17173.com/introduce/dj002_3.html",
  "https://zhidao.baidu.com/question/312080499.html",
];

/** Level-3 medicine uses native icons; each bottle with quality takes its own slot. */
function thirdTierMedicine(
  entityId: number,
  id: string,
  name: string,
  description: string,
  nativeIconId: number,
  effect: Omit<Extract<CombatItemEffect, { kind: "medicine" }>, "kind">,
  qualityBearing = true,
  referenceSources: string[] = XYQ_THIRD_TIER_SOURCES,
): InventoryItemData {
  return {
    entityId,
    id,
    referenceName: name,
    label: name,
    category: "medicine",
    description,
    referenceSources,
    mechanicsSource: "project-rule",
    stackable: !qualityBearing,
    iconIndex: 0,
    iconImage: `res://assets/items/trade-native/${nativeIconId}.webp`,
    ...(qualityBearing ? { qualityBearing: true } : {}),
    combatUsable: true,
    combatEffect: { kind: "medicine", tier: 3, ...effect },
  };
}

/** Wine: quality is the star level (7 to 13), drunk on oneself in battle; the rage and debuff formulas are in CombatItemEffect. */
function wine(
  entityId: number,
  id: string,
  name: string,
  description: string,
  iconIndex: number,
  effect: Omit<Extract<CombatItemEffect, { kind: "wine" }>, "kind">,
): InventoryItemData {
  return {
    entityId,
    id,
    referenceName: name,
    label: name,
    category: "wine",
    description: `${description}同星级的酒同一格最多叠 ${WINE_STACK} 瓶。`,
    referenceSources: ["https://htz.duoyi.com/news/news_17299.shtm"],
    mechanicsSource: "project-rule",
    stackable: true,
    maxStack: WINE_STACK,
    iconIndex,
    qualityBearing: true,
    combatUsable: true,
    combatEffect: { kind: "wine", ...effect },
  };
}

/**
 * Reference game level-3 medicine replicates the native medicine table `DRUG_FORMULA` (12081-12092 in
 * medicine data module 01243); the level in the formula is the level of the target being fed
 * (reference client data).
 */
const HTZ_THIRD_TIER_SOURCES = ["《幻唐志》离线药效表 seasondata.gamedata.drugdata 的 DRUG_FORMULA"];
/** Writes the effect formula for players: quality x coefficient + level x coefficient + base. */
function amountText(amount: ItemAmount): string {
  return [
    ...(amount.perQualityLevel ? [`品质×等级×${amount.perQualityLevel}`] : []),
    ...(amount.perQuality ? [`品质×${amount.perQuality}`] : []),
    ...(amount.perTargetLevel ? [`等级×${amount.perTargetLevel}`] : []),
    ...(amount.base ? [String(amount.base)] : []),
  ].join("＋") || "0";
}

function htzMedicine(
  entityId: number,
  id: string,
  name: string,
  flavor: string,
  effectText: string,
  nativeIconId: number,
  effect: Omit<Extract<CombatItemEffect, { kind: "medicine" }>, "kind">,
  note?: string,
): InventoryItemData {
  const description = [
    ...(flavor === "" ? [] : [flavor]),
    "【类型】三级药",
    `【作用】${effectText}`,
    ...([["气血", effect.hp], ["魔法", effect.mp], ["伤势", effect.injury]] as const)
      .flatMap(([label, amount]) => amount ? [`【恢复${label}】${amountText(amount)}`] : []),
    ...(note === undefined ? [] : [`【注意事项】${note}`]),
  ].join("\n");
  return thirdTierMedicine(entityId, id, name, description, nativeIconId, effect, true, HTZ_THIRD_TIER_SOURCES);
}

/** Level-2 medicine stacks up to 20 per slot, so each group's ten medicine slots in battle carry at most 200 level-2 medicines. */
export const SECOND_TIER_MEDICINE_STACK = 20;
/** Item bar rule (WEGO setting): golden wound medicine stacks five per slot, wine two bottles per slot (only the same star level stacks). */
export const GOLDEN_WOUND_MEDICINE_STACK = 5;
export const WINE_STACK = 2;

/**
 * Level-2 medicine replicates the reference game: ids 12061-12080, with names, descriptions, and
 * effects from the offline item table `seasondata.gamedata.itemdata` and the medicine table
 * `DRUG_FORMULA`, and icons from native item120 images (reference client data). No quality,
 * stackable. HP restore is a fixed value; mana restore scales with target level; shanchangqing and
 * snake gall only heal injury. Drops only from wild random encounters, and the source line in the
 * description is changed to WEGO's actual source.
 */
const HTZ_SECOND_TIER_SOURCES = ["《幻唐志》离线物品表 seasondata.gamedata.itemdata 与药效表 DRUG_FORMULA"];
const SECOND_TIER_MEDICINES: Array<[nativeId: number, id: string, name: string, flavor: string,
  effect: { hp?: number; injury?: number; mp?: readonly [perTargetLevel: number, base: number] }]> = [
  [12061, "shan_changqing", "山长青", "长在山中的美味野果，富含各种营养，可以补充气血", { injury: 50 }],
  [12062, "she_dan", "蛇胆", "凶猛的蟒蛇胆，是有名的药材，能够补血", { injury: 75 }],
  [12063, "ye_baitou", "也白头", "地下洞穴中长成的白色蘑菇，质如凝脂，色若玉石，能够补充气血", { hp: 100 }],
  [12064, "lvsong_guo", "吕宋果", "据说是天界流传下来的圣果，可以恢复气血", { hp: 100 }],
  [12065, "lingzhi", "灵芝", "神仙居住的山洞中生长了千百年的灵芝，可以恢复气血", { hp: 150 }],
  [12066, "zihua_lan", "紫花兰", "神奇的草药，夜间开花，花朵会随月亮而转动，可用来补充气血", { hp: 150 }],
  [12067, "yaoshen_hua", "药神花", "生长在深山幽谷药神种植的小草，有恢复气血的功效", { hp: 200 }],
  [12068, "xue_manao", "血玛瑙", "远古植物精华血凝而成类似玛瑙状药品，具有活气生血的功效", { hp: 200 }],
  [12069, "lvlian_san", "绿莲散", "传说是凝结在月宫桂树上的青霜制成", { hp: 250 }],
  [12070, "ziming_guo", "紫冥果", "生长在紫冥山顶的仙果，因长期吸取紫冥仙气，摄食后可以补充大量气血", { hp: 250 }],
  [12071, "chishi_zhi", "赤石脂", "从古石龙爪上采集的龙血精炼而成的补药，可以恢复魔法", { mp: [2.8, 0] }],
  [12072, "yueyue_hua", "月月花", "紫色的小花，花瓣如飞鸟的羽毛，非常美丽，可用来补充魔法", { mp: [2.8, 0] }],
  [12073, "qiyi_guo", "奇异果", "生长在冰原之地的果子，可用来补充魔法", { mp: [3, 25] }],
  [12074, "yeshang_zhu", "叶上珠", "海外荒岛出产的野果，有滋补元气的功效，可用来补充魔法", { mp: [3, 25] }],
  [12075, "qixing_cao", "七星草", "生长在巨龙巢穴附近的草药，据说能够壮人胆气，可用来补充魔法", { mp: [3, 25] }],
  [12076, "longwei_gu", "龙尾骨", "在神圣沙漠出现的灵兽白骨，具有药性，能够滋补强身，可以用来补充魔法", { mp: [3, 25] }],
  [12077, "beimu_hua", "贝母花", "生长在寒冷的高原上，是难得一见的珍贵草药，可以补充魔法", { mp: [3, 25] }],
  [12078, "ma_huang", "麻黄", "在地下历经千百年形成的具有神奇药性的麻黄，可以补充魔法", { mp: [3, 25] }],
  [12079, "song_jie", "松节", "古松掉落的松节，有着凝神祛风作用，可以补充魔法", { mp: [4, 20] }],
  [12080, "changshou_guo", "长寿果", "长寿仙人用元精之气培植而成神奇的果子，是魔法恢复的极品", { mp: [4, 20] }],
];

/** Item ids of level-2 medicine; random encounter drops pick from these. */
export const SECOND_TIER_MEDICINE_IDS: readonly string[] = SECOND_TIER_MEDICINES.map(([, id]) => id);

/** WEGO item ids stay at 10040-10059 (native ids from 12061 conflict with existing WEGO entities); native ids are used only for icons. */
function secondTierMedicine([nativeId, id, name, flavor, effect]: typeof SECOND_TIER_MEDICINES[number], index: number): InventoryItemData {
  const use = effect.injury !== undefined ? `治疗伤势${effect.injury}点` : effect.hp !== undefined ? `恢复气血${effect.hp}点` : "恢复魔法";
  return {
    entityId: 10040 + index,
    id,
    referenceName: name,
    label: name,
    category: "medicine",
    description: `${flavor}\n【类型】二级药\n【作用】${use}\n【主要来源】野外暗雷战斗掉落`,
    referenceSources: HTZ_SECOND_TIER_SOURCES,
    mechanicsSource: "project-rule",
    stackable: true,
    maxStack: SECOND_TIER_MEDICINE_STACK,
    iconIndex: 0,
    iconImage: `res://assets/items/trade-native/3${nativeId}.webp`,
    combatUsable: true,
    combatEffect: {
      kind: "medicine",
      ...(effect.hp === undefined ? {} : { hp: { base: effect.hp } }),
      ...(effect.injury === undefined ? {} : { injury: { base: effect.injury } }),
      ...(effect.mp === undefined ? {} : { mp: { base: effect.mp[1], perTargetLevel: effect.mp[0] } }),
    },
  };
}

/** The current V1 item catalog; the server writes it to Postgres and reads it back at every startup. */
const blessingPill: InventoryItemData = {
  entityId: 15308, id: "mhxy-blessing-pill", referenceName: "仙露丸子", label: "仙露丸子", category: "material",
  description: "在召唤兽打书页洗炼四格赐福。未锁定、锁一格、锁两格分别消耗1、5、25个。",
  referenceSources: [], mechanicsSource: "project-rule", stackable: true, iconIndex: 0,
  iconImage: "res://assets/items/icons/summon_rebirth_pill.webp",
};
const itemDefinitions: InventoryItemData[] = [
  ...(MHXY_SUMMON_SKILLS_ENABLED ? [blessingPill] : []),
  ...DIVINE_BEASTS.map((beast): InventoryItemData => {
    const label = `神兽之源·${beast.name.replace(/^神兽/, "")}`;
    return {
      // 15906 to 15928: keyed by native id so adding a beast never shifts the others.
      entityId: 15900 + beast.nativeId - 3000, id: `${DIVINE_BEAST_SOURCE_PREFIX}${beast.nativeId}`, referenceName: label, label,
      category: "material", description: `${beast.name}灵力的本源\n【品质】传说\n【作用】在长安城神兽使者处，1个直接兑换${beast.name}`,
      referenceSources: [], mechanicsSource: "project-rule", stackable: true, iconIndex: 9,
      iconImage: `res://assets/items/icons/divine-beast-source-${beast.nativeId}.webp`,
    };
  }),
  {
    entityId: 15309, id: IMMORTAL_BEAST_SOURCE_ITEM_ID, referenceName: "仙兽之源", label: "仙兽之源",
    category: "material", description: "仙兽灵气的本源\n【品质】传说\n【作用】在长安城神兽使者处，1个直接兑换仙兽翼龙，抵得上80个仙兽之灵",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true, iconIndex: 9,
    iconImage: "res://assets/items/icons/immortal-beast-source.webp",
  },
  {
    entityId: 12251, id: HIDDEN_WEAPON_ITEM_ID, referenceName: "梅花镖", label: "梅花镖",
    category: "equipment", description: "人物专用暗器\n【作用】战斗中投向一名存活敌人，造成固定伤害10，不消耗魔法、愤怒或能量\n【耐久】初始1000，实际投出即消耗1点，耗尽后保留但不能使用\n【补充耐久】背包右键花5000银两补充100耐久",
    referenceSources: ["幻唐志离线物品表12251、原生图标312251；战斗数值按本项目规则"],
    mechanicsSource: "project-rule", stackable: false, iconIndex: 0,
    iconImage: "res://assets/items/hidden-weapons/312251.webp",
    combatUsable: true, combatEffect: { kind: "hidden-weapon", baseDamage: 10 },
  },
  ...SPIRIT_MATERIALS.map((item, index): InventoryItemData => ({
    entityId: 15400 + index, id: item.itemId, referenceName: item.label, label: item.label,
    category: "material", description: item.description, referenceSources: [],
    mechanicsSource: "project-rule", stackable: true, iconIndex: 5,
    iconImage: "res://assets/ui/trade-center/mystic-stone.tres",
  })),
  {
    entityId: 15200, id: SUMMON_RUNE_WASH_ITEM_ID, referenceName: "召唤兽洗炼石", label: "召唤兽洗炼石",
    category: "material", description: "消耗一颗，为召唤兽指定一列洗炼2至5颗候选符石；选择保存后替换该列位置。",
    referenceSources: ["https://htz.duoyi.com/news/news_27485.shtm", "https://htz.duoyi.com/news/news_27596.shtm"],
    mechanicsSource: "project-rule", stackable: true, iconIndex: 5,
    iconImage: "res://assets/ui/trade-center/mystic-stone.tres",
  },
  ...[
    { id: GUAXIANG_STONE_ITEM, label: "八卦石", description: "开启卦象的材料\n【使用方法】1块随机开出一个卦象，5块指定开出一个卦象\n【注意事项】开出的卦象存入背包，再分配到人物的六个卦象格" },
    ...GUAXIANG.map(entry => ({ id: entry.itemId, label: entry.label, description: `【属性】${entry.statText}\n【特效】${entry.effect}` })),
  ].map((item, index): InventoryItemData => ({
    entityId: 15100 + index, id: item.id, referenceName: item.label, label: item.label,
    category: "material", description: item.description, referenceSources: [],
    mechanicsSource: "project-rule", stackable: true, iconIndex: 5,
    iconImage: "res://assets/ui/trade-center/mystic-stone.tres",
  })),
  ...[...RUNE_MATERIALS, { itemId: RUNE_ITEMS.fragment, label: "符石碎片", description: "用于兑换零星符石、符石升星、主属性及附加属性洗炼。" }].map((item, index) => ({
    entityId: 15000 + index, id: item.itemId, referenceName: item.label, label: item.label,
    category: "material" as const, description: item.description, referenceSources: ["https://htz.duoyi.com/news/news_27800.shtm"],
    mechanicsSource: "project-rule" as const, stackable: true, iconIndex: 5,
    iconImage: "res://assets/ui/trade-center/mystic-stone.tres",
  })),
  ...summonEquipmentMaterialShop.map((material): InventoryItemData => ({
    entityId: material.entityId,
    id: material.itemId,
    referenceName: material.label,
    label: material.label,
    category: "material",
    description: material.description,
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5,
  })),
  ...equipmentMaterialItems.map((material): InventoryItemData => ({
    entityId: material.entityId,
    id: material.itemId,
    referenceName: material.label,
    label: material.label,
    category: "material",
    description: material.description
      ? material.description.replaceAll("#r", "\n").replaceAll("#Y", "")
      : material.levelSource === "name-tier-inference"
        ? "可在装备打造界面购买与使用。"
        : "人物装备打造或宝石镶嵌材料，可在装备打造界面购买与使用。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5,
    ...(material.iconImage === undefined ? {} : { iconImage: material.iconImage }),
  })),
  { ...thirdTierMedicine(10001, "golden_wound_medicine", "金创药", `常见的疗伤药，恢复 350 点气血；没有品质，同一格最多叠 ${GOLDEN_WOUND_MEDICINE_STACK} 个。`, 312081, {
    hp: { base: 350 },
  }, false), maxStack: GOLDEN_WOUND_MEDICINE_STACK },
  htzMedicine(10002, "jade_recovery_medicine", "血还丹", "依据民间传统药方提炼而成的药丸", "恢复气血", 312082, {
    hp: { base: 20, perQuality: 5, perTargetLevel: 8.5 },
  }),
  {
    entityId: 10004,
    id: "summon_rebirth_pill",
    referenceName: "还童丹",
    label: "宠物洗练丹",
    category: "medicine",
    description: "已停用的旧版道具\n【注意事项】宠物洗练改为消耗账号材料，不再消耗本物品",
    referenceSources: ["https://htz.duoyi.com/news/news_27485.shtm"],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 8,
  },
  wine(10005, "cloud_wine", "珍露酒", "饮用后增加愤怒 = 星级×5+10，没有负面效果；品质就是星级，最低 7 星，最高 13 星。", 3, {
    rage: { base: 10, perQuality: 5 },
  }),
  wine(10077, "snake_gall_wine", "蛇胆酒", "饮用后增加愤怒 = 星级×10，同时降低自己的物理防御与法术防御（星级×10 点），持续到战斗结束。", 3, {
    rage: { base: 0, perQuality: 10 },
    defenseDown: { base: 0, perQuality: 10 },
  }),
  wine(10078, "drunken_dream_wine", "醉生梦死", "饮用后增加愤怒 = 星级×10，同时进入疯狂状态 2 到 3 回合：只能随机普通攻击，可能打到己方，受到的伤害增加 20%。", 3, {
    rage: { base: 0, perQuality: 10 },
    frenzy: true,
  }),
  htzMedicine(10079, "xiaoyao_powder", "逍遥散", "", "解除酒精类异常状态（疯狂、蛇胆酒的降防）并清空酒抗；恢复气血", 312089, {
    hp: { base: 0, perQuality: 1.8, perTargetLevel: 1.6 },
    cleanse: "alcohol",
  }),
  {
    entityId: 10007,
    id: "starforged_talisman",
    referenceName: "银河加护",
    label: "银河加护",
    category: "equipment",
    description: "宠物护符，可携带宠物技能；不与其他物品合并。",
    referenceSources: ["https://htz.duoyi.com/news/news_28276.shtm"],
    mechanicsSource: "reference-only",
    stackable: false,
    iconIndex: 4,
  },
  {
    entityId: 10008,
    id: "mist_crystal",
    referenceName: "星辰沙",
    label: "星辰沙",
    category: "material",
    description: "活动道具，可在同一格中叠加，数量不设上限。",
    referenceSources: ["https://htz.duoyi.com/news/news_27485.shtm"],
    mechanicsSource: "reference-only",
    stackable: true,
    iconIndex: 5,
  },
  {
    entityId: 10009,
    id: "ferry_token",
    referenceName: "寻宝令",
    label: "寻宝令",
    category: "quest",
    description: "活动寻宝道具，每枚独占一格。",
    referenceSources: ["https://htz.duoyi.com/diy/newcont/2026/yuandan/"],
    mechanicsSource: "reference-only",
    stackable: false,
    iconIndex: 6,
  },
  {
    entityId: 10010,
    id: "supply_pack",
    referenceName: "聚宝盒",
    label: "聚宝盒",
    category: "material",
    description: "活动奖励宝盒，每件独占一格。",
    referenceSources: ["https://htz.duoyi.com/diy/newcont/2026/chunji/"],
    mechanicsSource: "reference-only",
    stackable: false,
    iconIndex: 7,
  },
  {
    entityId: 10011,
    id: "divine_beast_spirit",
    referenceName: "神兽之灵",
    label: "神兽之灵",
    category: "material",
    description: "蕴含神兽灵力的奇物\n【作用】在长安城神兽使者处使用：50个兑换神兽（三选一），也可用于神兽换造型和进阶",
    referenceSources: ["https://htz.duoyi.com/news/news_27485.shtm"],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 9,
  },
  {
    entityId: 10012,
    id: "divine_beast_core_fragment",
    referenceName: "神兽内丹碎片",
    label: "神兽内丹碎片",
    category: "material",
    description: "散落至三界的神兽内丹碎片\n【使用方法】集齐50个后右键合成一个神兽内丹",
    referenceSources: ["https://htz.duoyi.com/diy/newcont/2026/cj/"],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 10,
    iconImage: "res://assets/items/trade-native/329039.webp",
  },
  {
    entityId: 10013,
    id: "divine_beast_core",
    referenceName: "神兽内丹",
    label: "神兽内丹",
    category: "material",
    description: "天女集仙山灵草聚星月之力萃炼而成，将其给予神兽服之，可以助神兽随机掌握一个额外的普通低级技能\n【使用方法】在召唤兽面板选中神兽后使用\n【使用等级】人物达到55级\n【注意事项】一只神兽最多只能额外学会一种技能，原有技能不被替换",
    referenceSources: ["https://htz.duoyi.com/diy/newcont/2026/cj/"],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 11,
    iconImage: "res://assets/items/trade-native/328990.webp",
  },
  {
    entityId: 10081,
    id: "immortal_beast_spirit",
    referenceName: "仙兽之灵",
    label: "仙兽之灵",
    category: "material",
    description: "凝聚着仙兽灵气的奇物\n【主要来源】高阶镇魔卫道、神魔之塔高层\n【作用】集齐80个，在长安城神兽使者处兑换一只仙兽翼龙，不限次数",
    referenceSources: ["幻唐志离线脚本01393物品12489仙兽之灵说明"],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 9,
    iconImage: "res://assets/items/trade-native/312489.webp",
  },
  {
    entityId: 10082,
    id: "immortal_beast_core_fragment",
    referenceName: "仙兽内丹碎片",
    label: "仙兽内丹碎片",
    category: "material",
    description: "仙兽内丹的碎片\n【使用方法】集齐50个后右键合成一个仙兽内丹",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 10,
    iconImage: "res://assets/items/trade-native/329039.webp",
  },
  {
    entityId: 10083,
    id: "immortal_beast_core",
    referenceName: "仙兽内丹",
    label: "仙兽内丹",
    category: "material",
    description: "上古仙兽在弥留之际会将毕生修为凝炼成丹，若为仙兽所用，可为仙兽额外随机增加一个普通低级技能\n【使用方法】在召唤兽面板选中仙兽后使用\n【使用等级】人物达到70级\n【注意事项】一只仙兽最多只能额外学会一种技能，原有技能不被替换",
    referenceSources: ["幻唐志离线脚本01393物品28991仙兽内丹说明"],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 11,
    iconImage: "res://assets/items/trade-native/328991.webp",
  },
  {
    // Native item 28998: in the reference game it raises tianpeng aptitude; WEGO setting changes it to a one-time tianpeng growth increase.
    entityId: 28998,
    id: JIUXIAO_FRAGMENT_ITEM_ID,
    referenceName: "九霄碎片",
    label: "九霄碎片",
    category: "material",
    description: `九霄天雷淬炼乾坤六合塔中群魔留下的碎片，蕴含无穷正气\n【作用】在召唤兽面板选中天蓬后使用，成长提高${JIUXIAO_FRAGMENT_GROWTH}\n【使用等级】人物达到${JIUXIAO_FRAGMENT_MIN_LEVEL}级\n【注意事项】每只天蓬只能用一次；洗宠后成长重洗，可再用一次`,
    referenceSources: ["原版物品 28998 九霄碎片说明"],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 12,
    iconImage: "res://assets/items/trade-native/328998.webp",
  },
  ...TRANSFORMATION_CARDS.map((card, index): InventoryItemData => ({
    entityId: card.entityId,
    id: card.itemId,
    referenceName: card.label,
    label: card.label,
    category: "transformation",
    description: transformationCardText(card),
    referenceSources: card.referenceSources,
    mechanicsSource: "project-rule",
    stackable: false,
    iconIndex: index % 12,
    iconImage: card.iconImage,
    transformationCard: card,
  })),
  {
    entityId: 10021,
    id: AFFIX_REROLL_STONE_ITEM_ID,
    referenceName: "词条洗炼石",
    label: "词条洗炼石",
    category: "material",
    description: "消耗一颗，重刷一件装备的两至三条次级属性，允许同类重复；保留已镶嵌的星辉石等级。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5, iconImage: "res://assets/items/icons/affix-reroll-stone.webp",
  },
  {
    entityId: 15300,
    id: EQUIPMENT_FORGE_CHARMS.passive.itemId,
    referenceName: EQUIPMENT_FORGE_CHARMS.passive.label,
    label: EQUIPMENT_FORGE_CHARMS.passive.label,
    category: "material",
    description: "保证打造出特效的符纸\n【作用】打造人物装备时选用，消耗一张，必定获得一个特效并算作第一特效；之后照常判定第二特效及以后各项\n【来源】仅由活动抽奖获得\n【注意事项】每次打造只能用一张符",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5,
    iconImage: "res://assets/items/icons/guaranteed-passive-charm.webp",
  },
  {
    entityId: 15301,
    id: EQUIPMENT_FORGE_CHARMS.rageAbility.itemId,
    referenceName: EQUIPMENT_FORGE_CHARMS.rageAbility.label,
    label: EQUIPMENT_FORGE_CHARMS.rageAbility.label,
    category: "material",
    description: "保证打造出特技的符纸\n【作用】打造人物装备时选用，消耗一张，必定获得一个特技；原本的特技几率并入第一特效几率\n【来源】仅由活动抽奖获得\n【注意事项】每次打造只能用一张符",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5,
    iconImage: "res://assets/items/icons/guaranteed-rage-ability-charm.webp",
  },
  {
    entityId: 15302,
    id: "activity_lottery_ticket",
    referenceName: "活动抽奖券",
    label: "活动抽奖券",
    category: "material",
    description: "活动排名的奖励凭证\n【使用方法】在活动抽奖面板消耗一张；看准往返的能量条点击停止，能量越高滑行越久，最终停下的格子决定奖品，未操作会自动停止\n【高端奖池】特效符、特技符、超级灵能果、幽海冥鲨元神、人物缘契\n【注意事项】获取的榜单与名次条件暂未开放",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 8,
  },
  {
    entityId: 15303, id: SUPER_GROWTH_FRUIT_ITEM_ID,
    referenceName: "超级灵能果", label: "超级灵能果", category: "material",
    description: "高端抽奖专属珍品\n【使用方法】右键选择一只宠物，将其实际成长率直接提升到当前参战等级档的红心标准\n【注意事项】已达红心时不能使用，不消耗道具",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/icons/super-growth-fruit.webp",
  },
  {
    entityId: 10096, id: SOUL_FRUIT_ITEM_ID,
    referenceName: "兽魂果", label: "兽魂果", category: "material",
    description: `由魔兽死后的魂魄凝结而成的果实，服用能提升召唤兽的能力\n【使用方法】右键选择一只本人召唤兽，或在召唤兽面板选中后点击使用\n【用途】召唤兽随机增加1点属性\n【使用上限】每只召唤兽可食用${SOUL_FRUIT_BASE_LIMIT}＋当前等级÷5＋2个（等级÷5向下取整）；吃满后改用糯米凉糕突破\n【主要来源】镇魔卫道、神魔之塔、天罡星与地煞星的奖池\n【注意事项】洗宠后食用记录与所加属性一并清空`,
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/trade-native/310096.webp",
  },
  {
    entityId: 27500, id: GLUTINOUS_RICE_CAKE_ITEM_ID,
    referenceName: "糯米凉糕", label: "糯米凉糕", category: "material",
    description: "一种特制的美味糕点，可助召唤兽突破兽魂果的上限\n【使用方法】右键选择一只本人召唤兽，或在召唤兽面板选中后点击使用\n【用途】兽魂果吃满后，每个糯米凉糕突破1次，召唤兽随机增加1点属性，突破次数不设上限\n【注意事项】兽魂果未吃满时不能使用，不消耗道具",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/trade-native/327500.webp",
  },
  {
    entityId: 15306, id: GUSHEN_PILL_ITEM_ID,
    referenceName: "固神丹", label: "固神丹", category: "material",
    description: "打书时保护技能的丹药\n【使用方法】在召唤兽面板打书时勾选使用，并选择要保护的技能；这一本兽诀不会顶掉该技能，每本消耗一颗\n【注意事项】宠物只剩一个技能时无需保护，不能勾选",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/icons/summon_rebirth_pill.webp",
  },
  {
    entityId: 15307, id: SUPER_GUSHEN_PILL_ITEM_ID,
    referenceName: "超级固神丹", label: "超级固神丹", category: "material",
    description: "打书时锁住第二个技能的珍贵丹药\n【使用方法】在召唤兽面板打书时，先勾选固神丹保护一个技能，再勾选超级固神丹选择第二个技能；这一本兽诀两个技能都不会被顶掉，各消耗一颗\n【注意事项】必须同时使用固神丹，不能单独使用；两个技能不能相同；宠物只有两个技能时不能锁两个\n【主要来源】活动奖池第十档，交易中心不出售",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/icons/summon_rebirth_pill.webp",
  },
  {
    entityId: 15304, id: SHARK_MOUNT_ESSENCE_ITEM_ID,
    referenceName: "幽海冥鲨元神", label: "幽海冥鲨元神", category: "material",
    description: "高端抽奖专属坐骑元神\n【适配】幻唐大陆的 26 位人物；三界名将暂不可骑\n【使用方法】右键使用后永久获得幽海冥鲨坐骑，账号内人物共用\n【注意事项】已拥有该坐骑时不能使用，元神保留",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/icons/shark-mount-essence-se.webp",
  },
  {
    // The icon reuses the reference game's native "mount nascent spirit: flight" 318000.
    entityId: 15628, id: MOUNT_FLIGHT_SCROLL_ITEM_ID,
    referenceName: "腾云诀", label: "腾云诀", category: "material",
    description: "让坐骑腾云驾雾的秘诀\n【使用方法】骑上坐骑后右键使用，当前坐骑永久学会飞行；之后可在快捷栏使用飞行起飞、降落\n【注意事项】未骑坐骑或当前坐骑已会飞时不能使用，秘诀保留",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/icons/mount-flight-scroll.webp",
  },
  ...Array.from({ length: MAX_STAR_STONE_LEVEL }, (_, index): InventoryItemData => ({
    // Level-10 and level-11 star stones were added after the level cap of 119, with ids in the free range from 12956.
    entityId: index < 9 ? 10022 + index : 12947 + index,
    id: starStoneItemId(index + 1),
    referenceName: `${index + 1}级星辉石`,
    label: `${index + 1}级星辉石`,
    category: "material",
    description: `【作用】同时强化装备的每条次级属性\n【镶嵌条件】装备已镶嵌${index}级星辉石，逐级镶嵌；可镶嵌的最高等级为装备等级÷10`,
    referenceSources: ["https://xyq.17173.com/content/2014-12-16/20141216090150215_all.shtml", "梦幻西游客户端物品表4244星辉石与图标item120/4244"],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5, iconImage: "res://assets/items/mhxy/star-radiance-stone.webp",
  })),
  {
    entityId: 10031,
    id: "summon_experience_book",
    referenceName: "宠物经验书",
    label: "宠物经验书",
    category: "material",
    description: "给一只召唤兽增加经验，等级越高一本能升的级数越少；召唤兽达到等级上限时不能使用。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 8,
  },
  {
    entityId: 10068,
    id: "demon_repelling_incense",
    referenceName: "摄妖香",
    label: "摄妖香",
    category: "material",
    description: "右键点燃，一个小时内，场景怪物等级上限低于你的野外不再遇到暗雷；去更高等级的场景不起作用。野外暗雷胜利后有几率掉落。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5,
  },
  {
    entityId: 10080,
    id: TELEPORT_STONE_ITEM_ID,
    referenceName: "传送石",
    label: "传送石",
    category: "quest",
    uniqueInBag: true,
    canStoreInWarehouse: false,
    description: "可在主城之间直接传送的灵石\n【使用方法】右键打开传送石面板，在各主城设置传送点并直接传送\n【注意事项】永久道具，使用不消耗；不可丢弃、不可出售",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: false,
    iconIndex: 5,
  },
  {
    entityId: 10097,
    id: BISHUI_PEARL_ITEM_ID,
    referenceName: "碧水珠",
    label: "碧水珠",
    category: "quest",
    uniqueInBag: true,
    canStoreInWarehouse: false,
    description: "鲁青为人族访客炼成的避水灵珠，含在身上可在湖底呼吸\n【用途】持有时可经巢湖岸守门台的水门进入居巢国\n【注意事项】永久道具，不消耗；由支线“碧水之约”获得",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: false,
    iconIndex: 11, iconImage: "res://assets/items/icons/bishui-pearl.webp",
  },
  {
    entityId: 10069,
    id: "dongming_herb",
    referenceName: "洞冥草",
    label: "洞冥草",
    category: "material",
    description: "战斗中选择一名敌人，查看一次当时的气血与气血上限，不占回合。每次查到消耗一株，无法使用时不消耗。野外暗雷胜利后有几率掉落。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5,
  },
  htzMedicine(10038, "nine_turn_revival_pill", "九转还魂丹", "据海外仙方炼成的仙丹，有起死回生之效", "复活并恢复较多气血及少量伤势", 312087, {
    hp: { base: 40, perQuality: 2.5, perTargetLevel: 3 },
    injury: { base: 40, perQuality: 2.5, perTargetLevel: 3 },
    revive: true,
  }),
  htzMedicine(10070, "jisheng_pill", "济生丸", "集多种草药之精华，可以补充精、气、神", "恢复较多气血及少量伤势", 312083, {
    hp: { base: 25, perQuality: 5, perTargetLevel: 5 },
    injury: { base: 0, perQuality: 2.3, perTargetLevel: 2 },
  }),
  htzMedicine(10071, "juyuan_pill", "聚元丹", "浓香的药丸，服用可固本强身，活骨补身", "恢复少量气血及较多伤势", 312084, {
    hp: { base: 20, perQuality: 3, perTargetLevel: 2.3 },
    injury: { base: 0, perQuality: 4, perTargetLevel: 4.5 },
  }),
  htzMedicine(10072, "jade_toad_pill", "还灵散", "凝神聚气的灵药，用名贵药材提炼而成", "恢复魔法", 312085, {
    mp: { base: 0, perTargetLevel: 9, perQualityLevel: 0.2 },
  }),
  htzMedicine(10073, "soul_return_dew", "归魂露", "自然之息精心炼制，有元神回归之效", "复活并恢复少量气血及较多伤势", 312088, {
    hp: { base: 30, perQuality: 1.7, perTargetLevel: 1.2 },
    injury: { base: 0, perQuality: 5, perTargetLevel: 2.8 },
    revive: true,
  }),
  htzMedicine(10074, "lingxin_pill", "灵心丸", "五种益脑的食物提炼而成，大幅增强记忆", "解除封印类异常状态；恢复气血并提高抗封率2回合", 312091, {
    hp: { base: 0, perQuality: 1.8, perTargetLevel: 1.6 },
    cleanse: "seal",
  }, "使用时，若目标未处于封类异常状态，使用后会陷入昏眩状态一回合"),
  htzMedicine(10075, "quemo_pill", "驱魔丹", "佐有道高僧之舍利子，有驱除邪毒之功效", "解除毒类异常状态；恢复气血并附加“抗毒”状态1回合", 312090, {
    hp: { base: 40, perQuality: 2.8, perTargetLevel: 2.4 },
    cleanse: "poison",
  }),
  htzMedicine(10076, "qiankun_pill", "乾坤丹", "异域魔族世代相传的圣药", "解除属性类异常状态；恢复气血并附加提高抗属性类异常几率状态2回合", 312092, {
    hp: { base: 15, perQuality: 2.3, perTargetLevel: 2.2 },
    cleanse: "attribute",
  }),
  ...SECOND_TIER_MEDICINES.map(secondTierMedicine),
  {
    entityId: 10060,
    id: "treasure_map",
    referenceName: "藏宝图",
    label: "藏宝图",
    category: "quest",
    description: "记录着一处藏宝地点的藏宝图；在藏宝坐标附近右键挖宝。每张图的坐标独立保存，不可叠加。",
    referenceSources: ["https://xys.17173.com/news/02012015/150359031.shtml"],
    mechanicsSource: "project-rule",
    stackable: false,
    iconIndex: 6,
    iconImage: "res://assets/items/treasure-map-icon.webp",
    treasureMapKind: "normal",
  },
  {
    entityId: 10061,
    id: "advanced_treasure_map",
    referenceName: "高级藏宝图",
    label: "高级藏宝图",
    category: "quest",
    description: "记录着一处稀有藏宝地点的高级藏宝图；在藏宝坐标附近右键挖宝。每张图的坐标独立保存，不可叠加。",
    referenceSources: ["https://xys.17173.com/news/02012015/150359031.shtml"],
    mechanicsSource: "project-rule",
    stackable: false,
    iconIndex: 7,
    iconImage: "res://assets/items/advanced-treasure-map-icon.webp",
    treasureMapKind: "advanced",
  },
  {
    entityId: 10063,
    id: SUMMON_EQUIPMENT_ITEM_IDS.collar,
    referenceName: "召唤兽项圈",
    label: "召唤兽项圈",
    category: "equipment",
    description: "召唤兽装备，提供攻击、灵力、速度或防御中的一种。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: false,
    iconIndex: 4,
  },
  {
    entityId: 10064,
    id: SUMMON_EQUIPMENT_ITEM_IDS.armor,
    referenceName: "召唤兽铠甲",
    label: "召唤兽铠甲",
    category: "equipment",
    description: "召唤兽装备，提供防御。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: false,
    iconIndex: 4,
  },
  {
    entityId: 10065,
    id: SUMMON_EQUIPMENT_ITEM_IDS.talisman,
    referenceName: "召唤兽护符",
    label: "召唤兽护符",
    category: "equipment",
    description: "召唤兽装备，固定携带两个技能，无携带等级\n【加工】三个同级护符合成一个同级护符，或用同级重置丹重置技能\n【来源】仅由活动或掉落获得，不可购买或出售",
    referenceSources: [SUMMON_TALISMAN_REFERENCE_SOURCE],
    mechanicsSource: "project-rule",
    stackable: false,
    iconIndex: 4,
  },
  {
    entityId: 10066,
    id: "myriad-spirit-sand",
    referenceName: "万象灵砂",
    label: "万象灵砂",
    category: "material",
    description: "玩家对战与挑战副本结算中有概率获得的特殊兑换材料；集齐50个可兑换一本特殊兽诀。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5,
    iconImage: "res://assets/items/icons/myriad-spirit-sand.webp",
  },
  {
    entityId: 10067,
    id: EQUIPMENT_SET_FRAGMENT_ITEM_ID,
    referenceName: "套装碎片",
    label: "套装碎片",
    category: "material",
    description: "两个套装碎片可以随机开启一份账号套装。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5,
  },
  {
    entityId: 10084,
    id: INVENTORY_BUNDLE_ITEM_ID,
    referenceName: "包袱",
    label: "包袱",
    category: "material",
    description: "用于装东西的包\n【作用】扩充背包，每次增加10格；第N次扩充消耗N个包袱。",
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 5,
    iconImage: "res://assets/items/trade-native/319804.webp",
  },
  ...Object.values(SUMMON_SKILL_CATALOG).map((skill): InventoryItemData => ({
    entityId: skill.bookEntityId,
    id: skill.bookItemId,
    referenceName: `${skill.label}兽诀`,
    label: `${skill.label}兽诀`,
    category: "material",
    description: `【使用方法】在召唤兽面板的打书页或元神培养页使用，学习${skill.label}\n【技能效果】${skill.description}`,
    referenceSources: Object.hasOwn(MHXY_SUMMON_SKILLS, skill.id) ? ["梦幻西游召唤兽资料"] : ["https://htz.duoyi.com/topic/pet/"],
    mechanicsSource: "project-rule",
    stackable: true,
    iconIndex: 8,
  })),
  // Nascent spirit cultivation items follow WEGO rules; yuanxiao and nascent spirit adornments borrow the native icons of the glutinous rice cake and normal adornments for now, and yuanling fruit uses the native yuanling fruit icon.
  ...NASCENT_SPIRIT_YUANXIAO_ITEMS.map((item, index): InventoryItemData => ({
    entityId: 15620 + index, id: item.itemId, referenceName: item.label, label: item.label, category: "material",
    description: `元神专用的元宵\n【使用方法】在元神窗口的培养页选择本人元神食用\n【用途】提升元神的${item.label.slice(0, 2)}资质，资质越高每个加得越少\n【使用上限】每项资质最多${NASCENT_SPIRIT_PROGRESSION_RULES.yuanxiao.maximumUses}个，最多吃到${NASCENT_SPIRIT_PROGRESSION_RULES.yuanxiao.aptitudeCap}；戴元神饰物另加${NASCENT_SPIRIT_ADORNMENT_BONUS}`,
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/trade-native/327500.webp",
  })),
  {
    entityId: 15625, id: NASCENT_SPIRIT_FRUIT_ITEM_ID, referenceName: "元灵果", label: "元灵果", category: "material",
    description: `元神唯一的长线培养果实，可以无限食用\n【使用方法】在元神窗口的培养页选择本人元神食用\n【用途】成长未满${NASCENT_SPIRIT_GROWTH_CAP}时每个提升成长${NASCENT_SPIRIT_FRUIT_GROWTH_STEP}；成长满后每个随机增加1点属性，不设上限\n【主要来源】镇魔卫道、神魔之塔等活动的奖池，交易中心不出售`,
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/trade-native/310095.webp",
  },
  {
    entityId: 15627, id: NASCENT_SPIRIT_ESSENCE_ITEM_ID, referenceName: "元神之灵", label: "元神之灵", category: "material",
    description: `凝聚着元神灵气的灵液，可以化形为一只新元神\n【使用方法】右键使用，获得一只新元神，外观随机\n【初始属性】0级，五项资质${NASCENT_SPIRIT_GIFT.aptitudes.attack}，成长${NASCENT_SPIRIT_GIFT.growth}\n【主要来源】积分商店用 PVE 积分或 PVP 积分兑换，交易中心不出售\n【注意事项】玩家${NASCENT_SPIRIT_UNLOCK_LEVEL}级后才能使用，元神数量不限`,
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/mhxy/nascent-spirit-essence.webp",
  },
  {
    entityId: 15626, id: NASCENT_SPIRIT_ADORNMENT_ITEM_ID, referenceName: "元神饰物", label: "元神饰物", category: "material",
    description: `元神的饰物\n【使用方法】在元神窗口的培养页选择本人元神佩戴\n【作用】五项资质与元宵上限各提高${NASCENT_SPIRIT_ADORNMENT_BONUS}点\n【注意事项】每只元神一件，戴上后不能取下`,
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/items/trade-native/315000.webp",
  },
  ...TRADE_CENTER_REFERENCE_ITEMS,
  // Guixu proof: one stackable item per "kind x star level", with affixes fixed by kind.
  ...GUIXU_KINDS.flatMap((kind, kindIndex) => Array.from({ length: GUIXU_MAX_STAR }, (_, starIndex): InventoryItemData => ({
    entityId: 15800 + kindIndex * GUIXU_MAX_STAR + starIndex,
    id: guixuProofItemId(kind.id, starIndex + 1),
    referenceName: "归墟之证",
    label: guixuProofLabel(kind, starIndex + 1),
    category: "material",
    description: `开启挑战的凭证：${kind.name}，${guixuStarName(starIndex + 1)}，一次连打${kind.stageCount}关\n`
      + `【使用方法】${GUIXU_MIN_LEVEL}级起，持挑战令到${kind.npcName}处选择“开启”；开启即消耗本挑战令并领到限时${GUIXU_TASK_DURATION_MS / 60_000}分钟的任务，时限内失败可再挑战，超时或放弃任务作废、挑战令不退还\n`
      + `【词条】\n${guixuAffixText(kind)}\n`
      + `【获取】日常星将、降妖、万象试炼、镇魔卫道、神魔之塔、盘龙镇柱与世界首领`,
    referenceSources: [],
    mechanicsSource: "project-rule",
    stackable: true,
    // All star levels of one kind share one icon.
    iconIndex: 8, iconImage: `res://assets/items/icons/guixu-proof-${kind.id.replaceAll("_", "-")}.webp`,
  }))),
  ...formations.filter(formation => formation.id !== DEFAULT_FORMATION_ID).map((formation, index): InventoryItemData => ({
    entityId: 15310 + index, id: `${FORMATION_BOOK_PREFIX}${formation.id}`,
    referenceName: `${formation.label}阵法书`, label: `${formation.label}阵法书`, category: "material",
    description: [
      `【使用方法】右键让当前领队学会${formation.label}；每名角色只能掌握一种阵法，新学会的覆盖旧阵法，阵技重置为1级`,
      // Formation descriptions are written line by line as "name: content", and item tooltips turn them into bracketed name sections; the source line is a research record and is not shown to players.
      ...formationDescription(formation).split("\n").filter(line => !line.startsWith("来源：")).map(line => line.replace(/^([^：]{1,6})：/, "【$1】")),
    ].join("\n"),
    referenceSources: formation.source === "幻唐志原件" ? ["幻唐志离线脚本03187逐号位效果、宠物加成与相克表"] : ["梦幻西游阵法号位与相克关系，按幻唐志号位格式改写"],
    mechanicsSource: "project-rule", stackable: true,
    iconIndex: 8, iconImage: "res://assets/ui/trade-center/skill-scroll.tres",
  })),
  {
    entityId: 15331, id: FORMATION_SKILL_BOOK_ITEM_ID,
    referenceName: "阵法技能宝典", label: "阵法技能宝典", category: "material",
    description: `收录历代名将谋士研究阵技的心得\n【使用方法】右键让当前领队已学阵法的阵技提升1级，最高${FORMATION_SKILL_MAX_LEVEL}级\n【发动阵技】阵法生效时士气满${FORMATION_MORALE_MAX}点，队伍任意一人可随本回合指令发动\n【注意事项】未学阵法、阵法没有阵技或已满级时不消耗`,
    referenceSources: ["幻唐志离线脚本01388阵法技能宝典说明"], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 8, iconImage: "res://assets/ui/trade-center/skill-scroll.tres",
  },
  {
    entityId: 15330, id: CHARACTER_BOND_ITEM_ID,
    referenceName: "人物缘契", label: "人物缘契", category: "material",
    description: "与幻唐人物结缘的契约\n【使用方法】右键随机解锁一名尚未解锁的幻唐人物，解锁后可花银两招募，并能担任领队\n【来源】活动抽奖\n【注意事项】全部人物已解锁时不能使用，缘契保留",
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/ui/trade-center/ruyi-jade.tres",
  },
  ...NATIVE_CHARACTERS.map((actor, index): InventoryItemData => ({
    // Fantasy Westward Journey partner tokens use the fixed id registered in the partner table, avoiding the war soul materials from 15400.
    entityId: mhxyPartner(actor.id)?.tokenEntityId ?? 15340 + index,
    id: partnerTokenItemId(actor.id),
    referenceName: `${actor.name}信物`, label: `${actor.name}信物`, category: "material",
    description: `${actor.name}留下的随身信物\n【品质】${NATIVE_CHARACTER_QUALITY_LABELS[nativeCharacterQuality(actor.id)]}\n【使用方法】尚未解锁${actor.name}时，右键消耗${NATIVE_IDENTITY_UNLOCK_TOKEN_COST}个解锁该人物；已解锁时右键为人物特性升一阶，同一身份招募的所有角色共享阶数；从1阶起依次消耗${NATIVE_TRAIT_TIER_TOKEN_COSTS.join("、")}个，最高${NATIVE_TRAIT_MAX_TIER}阶\n【领队特性】第3阶起依次解锁场外、副本、战斗三项\n【注意事项】数量不足或已满阶时不消耗`,
    referenceSources: [], mechanicsSource: "project-rule", stackable: true,
    iconIndex: 0, iconImage: "res://assets/ui/trade-center/moon-jade.tres",
  })),
];

export type ItemEntryFunction =
  | "claimNascentSpirit"
  | "unavailable" | "openHiddenWeaponRepair" | "useCombatItem" | "useDongmingHerb" | "openTransformationMenu" | "openSummonEquipmentWorkshop"
  | "openTeleportStone" | "digTreasureMap" | "useIncense"
  | "upgradeCharacterSpirit" | "openCharacterRunePack" | "openDragonSoulPack" | "openSealedCharacterRune" | "decomposeYunlingStone" | "exchangeFiveTreasures" | "craftDivineBeastCore" | "useDivineBeastCore" | "useLinglongFlower" | "wearSummonAdornment" | "useJiuxiaoFragment"
  | "craftImmortalBeastCore" | "useImmortalBeastCore"
  | "openRandomGuaxiang" | "openEquipmentSet" | "unlockSharkMount" | "teachMountFlight" | "expandInventory" | "maximizeSummonGrowth" | "feedSoulFruit"
  | "feedSummonExperienceBook" | "learnSummonSkill" | "restoreSummonPotential" | "equipSummonEquipment" | "learnFormation" | "raiseFormationSkill" | "unlockRandomIdentity" | "raiseIdentityTier";

export interface ItemEntryDefinition {
  function: ItemEntryFunction;
  description: string;
}

export interface InventoryItemDefinition extends InventoryItemData {
  uniqueInBag: boolean;
  canStoreInWarehouse: boolean;
  interactions: {
    bagRightClick: ItemEntryDefinition;
    summonUse: ItemEntryDefinition;
    battleCharacterUse: ItemEntryDefinition;
    battleSummonUse: ItemEntryDefinition;
  };
}

/** The four entry points come from one shared definition; permission is decided by the actual user. */
export function defineInventoryItem(item: InventoryItemData): InventoryItemDefinition {
  const unavailable = (description: string): ItemEntryDefinition => ({ function: "unavailable", description });
  let bagRightClick = unavailable("此物品在对应玩法面板中随操作使用，不支持普通背包右键直接使用。");
  let summonUse = unavailable("此物品不能从召唤兽物品入口使用。");
  if (item.mechanicsSource !== "project-rule") {
    bagRightClick = unavailable("此物品暂不能使用，右键不会消耗。");
    summonUse = unavailable("此物品暂不能给召唤兽使用，不会消耗。");
  } else if (item.id === SHARK_MOUNT_ESSENCE_ITEM_ID) {
    bagRightClick = { function: "unlockSharkMount", description: "消耗元神，永久解锁账号共用的幽海冥鲨坐骑；已拥有时不消耗。" };
  } else if (item.id === MOUNT_FLIGHT_SCROLL_ITEM_ID) {
    bagRightClick = { function: "teachMountFlight", description: "消耗腾云诀，当前骑着的坐骑永久学会飞行；未骑坐骑或已会飞时不消耗。" };
  } else if (item.id === NASCENT_SPIRIT_ESSENCE_ITEM_ID) {
    bagRightClick = { function: "claimNascentSpirit", description: `消耗1个元神之灵，获得一只外观随机的新元神；玩家未满${NASCENT_SPIRIT_UNLOCK_LEVEL}级时不消耗。` };
  } else if (item.id.startsWith(DIVINE_BEAST_SOURCE_PREFIX)) {
    bagRightClick = unavailable("请到长安城神兽使者处，用1个神兽之源兑换对应的神兽。");
  } else if (item.id === IMMORTAL_BEAST_SOURCE_ITEM_ID) {
    bagRightClick = unavailable("请到长安城神兽使者处，用1个仙兽之源兑换仙兽翼龙。");
  } else if (item.id.startsWith(FORMATION_BOOK_PREFIX)) {
    bagRightClick = { function: "learnFormation", description: "消耗阵法书，让当前领队（或指定角色）学会该阵法，覆盖原有阵法；已掌握同一阵法时不消耗。" };
  } else if (item.id === FORMATION_SKILL_BOOK_ITEM_ID) {
    bagRightClick = { function: "raiseFormationSkill", description: "消耗宝典，让当前领队（或指定角色）已学阵法的阵技提升1级；不能提升时不消耗。" };
  } else if (item.id === CHARACTER_BOND_ITEM_ID) {
    bagRightClick = { function: "unlockRandomIdentity", description: "消耗缘契，随机解锁一名尚未解锁的幻唐人物；全部已解锁时不消耗。" };
  } else if (item.id.startsWith(PARTNER_TOKEN_PREFIX)) {
    bagRightClick = { function: "raiseIdentityTier", description: "尚未解锁该人物时消耗1个信物解锁；已解锁时按当前阶数消耗对应数量的信物升一阶；数量不足或已满阶时不消耗。" };
  } else if (item.id === SUPER_GROWTH_FRUIT_ITEM_ID) {
    bagRightClick = { function: "maximizeSummonGrowth", description: "选择一只本人宠物，将实际成长提升至红心；已达红心时不消耗。" };
    summonUse = { function: "maximizeSummonGrowth", description: "将当前宠物的实际成长提升至红心；已达红心时不消耗。" };
  } else if (item.id === SOUL_FRUIT_ITEM_ID || item.id === GLUTINOUS_RICE_CAKE_ITEM_ID) {
    const effect = item.id === SOUL_FRUIT_ITEM_ID
      ? "消耗1个，随机加1点属性；已吃满上限时不消耗，改用糯米凉糕突破。"
      : "兽魂果吃满后消耗1个突破1点，随机加1点属性；未吃满时不消耗。";
    bagRightClick = { function: "feedSoulFruit", description: `选择一只本人召唤兽，${effect}` };
    summonUse = { function: "feedSoulFruit", description: `给当前选中的召唤兽使用，${effect}` };
  } else if (item.combatEffect?.kind === "hidden-weapon") {
    bagRightClick = { function: "openHiddenWeaponRepair", description: "打开暗器详情与补充耐久面板；每次5000银两补充100耐久，打开不扣费。" };
    summonUse = unavailable("暗器只能由人物在战斗中使用，不能给召唤兽使用。");
  } else if (Object.values(SUMMON_EQUIPMENT_ITEM_IDS).includes(item.id)) {
    bagRightClick = { function: "openSummonEquipmentWorkshop", description: "打开装备合成或护符重置面板，不给宠物穿戴。" };
    summonUse = { function: "equipSummonEquipment", description: "给当前选中的召唤兽穿戴这件装备，替换下来的装备返回背包。" };
  } else if (item.id.startsWith("talisman_reset_pill_")) {
    bagRightClick = { function: "openSummonEquipmentWorkshop", description: "打开同等级护符重置面板，选择护符后再确认消耗。" };
    summonUse = unavailable("重置丹用于加工护符，不能直接给召唤兽使用；请在普通背包右键打开重置面板。");
  } else if (item.id === "divine_beast_core") {
    bagRightClick = unavailable("请从召唤兽面板选中神兽，再点击神兽内丹使用。");
    summonUse = { function: "useDivineBeastCore", description: "消耗一个神兽内丹，让当前选中的神兽随机多学会一个普通低级技能；非神兽或已用过时不消耗。" };
  } else if (item.id === "divine_beast_core_fragment") {
    bagRightClick = { function: "craftDivineBeastCore", description: "消耗50个神兽内丹碎片合成一个神兽内丹；不足时不消耗。" };
  } else if (item.id === "immortal_beast_core") {
    bagRightClick = unavailable("请从召唤兽面板选中仙兽，再点击仙兽内丹使用。");
    summonUse = { function: "useImmortalBeastCore", description: "消耗一个仙兽内丹，让当前选中的仙兽随机多学会一个普通低级技能；非仙兽或已用过时不消耗。" };
  } else if (item.id === "immortal_beast_core_fragment") {
    bagRightClick = { function: "craftImmortalBeastCore", description: "消耗50个仙兽内丹碎片合成一个仙兽内丹；不足时不消耗。" };
  } else if (item.id === "immortal_beast_spirit") {
    bagRightClick = unavailable("请到长安城神兽使者处，用80个仙兽之灵兑换仙兽翼龙。");
  } else if (item.id === SUMMON_POTENTIAL_BOOK_ITEM_ID) {
    bagRightClick = unavailable("请从召唤兽面板选择对应宠物，再点击物品使用。");
    summonUse = { function: "restoreSummonPotential", description: "消耗一本魔兽要诀·潜能，为当前选中的召唤兽随机补回一个被顶掉的天生技能；没有可补回的技能时不消耗。" };
  } else if (item.id === JIUXIAO_FRAGMENT_ITEM_ID) {
    bagRightClick = unavailable("请从召唤兽面板选中天蓬，再点击九霄碎片使用。");
    summonUse = { function: "useJiuxiaoFragment", description: "消耗一个九霄碎片，给当前选中的天蓬提高成长；不是天蓬、已经用过或人物等级不够时不消耗。" };
  } else if (NASCENT_SPIRIT_YUANXIAO_ITEMS.some(entry => entry.itemId === item.id)
    || item.id === NASCENT_SPIRIT_FRUIT_ITEM_ID || item.id === NASCENT_SPIRIT_ADORNMENT_ITEM_ID) {
    bagRightClick = unavailable("请在元神窗口的培养页选择元神后使用。");
  } else if (SUMMON_ADORNMENT_ITEMS.some(adornment => adornment.id === item.id)) {
    bagRightClick = unavailable("请从召唤兽面板选中要佩戴的召唤兽，再点击饰物使用。");
    summonUse = { function: "wearSummonAdornment", description: "给当前选中的召唤兽戴上饰物，改变造型并提高各项资质；饰物与召唤兽不对应、已戴过或特殊饰物未先戴普通饰物时不消耗。戴上后不能取下。" };
  } else if (item.id.startsWith("linglong_flower_") || item.id === "rare_linglong_flower") {
    bagRightClick = unavailable("请从召唤兽面板选中要染色的召唤兽，再点击玲珑花使用。");
    summonUse = { function: "useLinglongFlower", description: "给当前选中的召唤兽染色：随机出两套新配色，再从原方案、方案一、方案二中选一套；花的等级或种类不对时不消耗。" };
  } else if (item.id === GUSHEN_PILL_ITEM_ID) {
    bagRightClick = unavailable("固神丹在召唤兽面板打书时勾选使用。");
    summonUse = unavailable("固神丹在召唤兽面板打书时勾选使用，不能单独服用。");
  } else if (item.id === SUPER_GUSHEN_PILL_ITEM_ID) {
    bagRightClick = unavailable("超级固神丹在召唤兽面板打书时，先勾选固神丹，再勾选它保护第二个技能。");
    summonUse = unavailable("超级固神丹要和固神丹一起在打书时勾选使用，不能单独服用。");
  } else if (item.id === "summon_experience_book" || item.id.startsWith("summon_skill_book_")) {
    bagRightClick = unavailable("请从召唤兽面板选择对应宠物，再点击物品使用。");
    summonUse = item.id === "summon_experience_book"
      ? { function: "feedSummonExperienceBook", description: "消耗一本宠物经验书，为当前选中的召唤兽增加经验。" }
      : { function: "learnSummonSkill", description: "消耗这本兽诀，给当前选中的召唤兽学习对应技能，按现有打书规则替换技能。" };
  } else if (item.transformationCard) {
    bagRightClick = { function: "openTransformationMenu", description: "打开角色变身或卡片合成菜单。" };
  } else if (item.treasureMapKind) {
    bagRightClick = { function: "digTreasureMap", description: "在藏宝坐标附近挖宝，成功后消耗这张藏宝图。" };
  } else {
    const direct: Record<string, ItemEntryDefinition> = {
      elf_heart: { function: "upgradeCharacterSpirit", description: "升级账号共享战魂印，消耗数量按目标等级计算。" },
      ...Object.fromEntries(Object.entries(DRAGON_SOUL_PACK_ITEMS).map(([id, soul]) => [id,
        { function: "openDragonSoulPack", description: `把这一格的${item.label}整组用完，每个为化龙鼎增加${soul}龙魂；化龙鼎未开启时不消耗。` }])),
      [RUNE_ITEMS.pack]: { function: "openCharacterRunePack", description: `消耗一个符石碎片包，为队长的符石材料增加${RUNE_PACK_FRAGMENTS}个碎片。` },
      [RUNE_ITEMS.sealed]: { function: "openSealedCharacterRune", description: `开启尘封的符石，为队长的符石材料增加${RUNE_SEALED_FRAGMENTS}个碎片。` },
      [RUNE_ITEMS.spirit]: { function: "decomposeYunlingStone", description: `分解一颗蕴灵石，为队长的符石材料增加${RUNE_SPIRIT_FRAGMENTS}个碎片。` },
      [GUAXIANG_STONE_ITEM]: { function: "openRandomGuaxiang", description: "消耗一块八卦石，随机开启一个账号卦象。" },
      [EQUIPMENT_SET_FRAGMENT_ITEM_ID]: { function: "openEquipmentSet", description: "消耗两个套装碎片，随机开启一份账号套装。" },
      demon_repelling_incense: { function: "useIncense", description: "消耗一支摄妖香，一个小时内在怪物等级上限低于你的场景不再遇到暗雷。" },
      [TELEPORT_STONE_ITEM_ID]: { function: "openTeleportStone", description: "打开传送点面板；道具永久保留，打开面板不消耗。" },
      [INVENTORY_BUNDLE_ITEM_ID]: { function: "expandInventory", description: "扩充背包10格：第N次扩充消耗N个包袱，数量不足时不消耗。" },
    };
    if (direct[item.id]) bagRightClick = direct[item.id]!;
    else if (FIVE_TREASURE_ITEM_IDS.includes(item.id)) bagRightClick = { function: "exchangeFiveTreasures", description: "龙鳞、凤羽、虎牙、龟背、玄机石各消耗一个，兑换一张高级藏宝图；缺少任意一件时不消耗。" };
    else if (item.id === "dongming_herb") {
      bagRightClick = unavailable("洞冥草只能在战斗中通过道具指令使用。");
      summonUse = unavailable("洞冥草只能在战斗中通过道具指令使用。");
    } else if (item.combatUsable) {
      bagRightClick = unavailable("此物品在战斗中通过道具指令使用，不能在场外背包直接使用。");
      summonUse = unavailable("此物品在战斗中通过道具指令选择目标，不能从场外召唤兽物品入口使用。");
    }
  }
  const battleCharacterUse: ItemEntryDefinition = item.mechanicsSource === "project-rule" && item.combatUsable && item.combatEffect
    ? { function: "useCombatItem", description: item.combatEffect.kind === "hidden-weapon"
      ? "人物向一名存活敌人投掷暗器，实际投出即消耗1点耐久，不消耗魔法、愤怒或能量。"
      : item.combatEffect.kind === "wine"
      ? "战斗中通过道具指令饮用，实际增加愤怒才消耗一份并附加酒类效果。"
      : "战斗中通过道具指令选择友方目标，药效成功才消耗。复活药必须实际拉起目标。" }
    : item.id === "dongming_herb" ? { function: "useDongmingHerb", description: "选择一名敌人，查看一次当时的气血与气血上限，不占回合。每次查到消耗一株，无法使用时不消耗。" }
    : unavailable("禁止在战斗中使用此物品。" + (item.mechanicsSource !== "project-rule" ? "战斗效果暂未开放。" : ""));
  const battleSummonUse = item.combatEffect?.kind === "hidden-weapon"
    ? unavailable("禁止召唤兽使用暗器；只能由人物在战斗中投掷。") : battleCharacterUse;
  return {
    ...item,
    uniqueInBag: item.uniqueInBag ?? false,
    canStoreInWarehouse: item.canStoreInWarehouse ?? true,
    interactions: { bagRightClick, summonUse, battleCharacterUse, battleSummonUse },
  };
}

/** Writes the quality as the second description line, which is where clients read it from. */
function withQuality(item: InventoryItemData): InventoryItemData {
  const quality = itemQuality(item.id);
  if (!quality || item.description.includes("【品质】")) return item;
  const [lead, ...rest] = item.description.split("\n");
  return { ...item, description: [lead, `【品质】${quality}`, ...rest].join("\n") };
}

export const inventoryItems: InventoryItemDefinition[] = itemDefinitions.map(item => defineInventoryItem(withQuality(item)));

const itemById = new Map(inventoryItems.map((item) => [item.id, item]));
// Keep owned books in their slots across a flag change without publishing them in the item catalog.
const dormantBooks = new Map<string, InventoryItemDefinition>();
if (!MHXY_SUMMON_SKILLS_ENABLED) {
  dormantBooks.set(blessingPill.id, defineInventoryItem({ ...blessingPill, label: "未开放材料", description: "当前未开放，已保留。" }));
  for (const skillId of mhxySkillIds) {
    const id = `summon_skill_book_${skillId}`;
    dormantBooks.set(id, defineInventoryItem({
      id, entityId: MHXY_SUMMON_SKILLS[skillId].entityId - 37000, label: "未开放兽诀", referenceName: "未开放兽诀",
      category: "material", description: "当前未开放，已保留。", stackable: true, iconIndex: 8,
      referenceSources: [], mechanicsSource: "reference-only",
    }));
  }
}

/** Loads the catalog read from the database so server rules and catalog queries use the same item definitions. */
export function setInventoryItemCatalog(items: InventoryItemDefinition[]): void {
  inventoryItems.splice(0, inventoryItems.length, ...items);
  itemById.clear();
  for (const item of items) itemById.set(item.id, item);
}
const categoryRank: Record<InventoryCategory, number> = {
  medicine: 0,
  wine: 1,
  equipment: 2,
  material: 3,
  transformation: 4,
  quest: 5,
};

/** Whether the item catalog has this item; deleted items in old saves are dropped based on this. */
export function isKnownInventoryItem(itemId: string): boolean {
  return itemById.has(itemId) || dormantBooks.has(itemId);
}

export function getInventoryItem(itemId: string): InventoryItemDefinition {
  const item = itemById.get(itemId) ?? dormantBooks.get(itemId);
  if (!item) {
    throw new Error(`未知物品：${itemId}。`);
  }
  return item;
}

export function qualityLabel(quality: ItemQuality | undefined): string {
  return quality === undefined ? "无品质" : `品质 ${quality}`;
}

/** Effect value is the four ItemAmount terms summed and rounded down; throws when the quality or target level the formula needs is missing. */
export function itemAmount(amount: ItemAmount, quality: ItemQuality | undefined, targetLevel?: number): number {
  if ((amount.perQuality !== undefined || amount.perQualityLevel !== undefined) && quality === undefined) {
    throw new Error("这种药品需要品质才能计算效果。");
  }
  if ((amount.perTargetLevel !== undefined || amount.perQualityLevel !== undefined) && targetLevel === undefined) {
    throw new Error("这种药品需要目标等级才能计算效果。");
  }
  const q = quality ?? 0;
  const level = targetLevel ?? 0;
  const value = amount.base + (amount.perQuality ?? 0) * q + (amount.perTargetLevel ?? 0) * level
    + (amount.perQualityLevel ?? 0) * q * level;
  // Round to thousandths first, then round down, to avoid floating point error in fractional products such as 2.8 x level.
  return Math.floor(Math.round(value * 1000) / 1000);
}

function assertSlotQuality(item: InventoryItemDefinition, quality: ItemQuality | undefined): void {
  if (item.qualityBearing && (quality === undefined || !Number.isInteger(quality) || quality <= 0)) {
    throw new Error(`${item.label}的品质必须是正整数。`);
  }
  if (!item.qualityBearing && quality !== undefined) {
    throw new Error(`${item.label}没有品质。`);
  }
}

function stackLimit(itemId: string): number {
  return getInventoryItem(itemId).maxStack ?? Number.POSITIVE_INFINITY;
}

export function canStackSlots(left: InventorySlot, right: InventorySlot): boolean {
  const item = getInventoryItem(left.itemId);
  return left.itemId === right.itemId
    && left.quality === right.quality
    && left.summonEquipment === undefined
    && right.summonEquipment === undefined
    && item.stackable;
}

export function moveInventorySlot(state: InventoryState, fromIndex: number, toIndex: number): InventoryState {
  assertSourceSlotIndex(state, fromIndex);
  assertSlotIndex(toIndex);
  if (fromIndex === toIndex) {
    return cloneInventoryState(state);
  }

  const slots = cloneSlots(state.slots);
  const source = slots[fromIndex];
  if (!source) {
    return { slots };
  }

  ensureSlotIndex(slots, toIndex);

  const destination = slots[toIndex];
  if (!destination) {
    slots[toIndex] = source;
    slots[fromIndex] = null;
    return { slots };
  }

  const room = stackLimit(source.itemId) - destination.quantity;
  if (canStackSlots(source, destination) && room > 0) {
    const moved = Math.min(room, source.quantity);
    slots[toIndex] = { ...destination, quantity: destination.quantity + moved };
    slots[fromIndex] = moved < source.quantity ? { ...source, quantity: source.quantity - moved } : null;
    return { slots };
  }

  slots[fromIndex] = destination;
  slots[toIndex] = source;
  return { slots };
}

export function sortInventory(state: InventoryState, capacity: number): InventoryState {
  const normalized: InventorySlot[] = [];
  const stackBuckets = new Map<string, InventorySlot>();

  for (const slot of state.slots) {
    if (!slot) continue;
    const item = getInventoryItem(slot.itemId);
    if (!item.stackable) {
      normalized.push({ ...slot, quantity: 1 });
      continue;
    }

    const bucketKey = `${slot.itemId}:${slot.quality ?? ""}`;
    const existing = stackBuckets.get(bucketKey);
    if (existing) {
      existing.quantity += slot.quantity;
    } else {
      stackBuckets.set(bucketKey, { ...slot });
    }
  }

  // After merging, re-split into slots by the stack limit.
  for (const slot of stackBuckets.values()) {
    const limit = stackLimit(slot.itemId);
    for (let remaining = slot.quantity; remaining > 0; remaining -= limit) {
      normalized.push({ ...slot, quantity: Math.min(remaining, limit) });
    }
  }

  normalized.sort(compareSlots);
  const slotCount = Math.max(capacity, normalized.length);
  return {
    slots: [...normalized, ...Array<InventorySlot | null>(slotCount - normalized.length).fill(null)],
  };
}

export function inventorySummary(state: InventoryState): InventorySummary {
  const categoryCounts: Record<InventoryCategory, number> = {
    medicine: 0,
    wine: 0,
    equipment: 0,
    material: 0,
    transformation: 0,
    quest: 0,
  };
  let occupiedSlots = 0;
  let totalItems = 0;

  for (const slot of state.slots) {
    if (!slot) continue;
    occupiedSlots += 1;
    totalItems += slot.quantity;
    categoryCounts[getInventoryItem(slot.itemId).category] += slot.quantity;
  }

  return { occupiedSlots, totalItems, categoryCounts };
}

/**
 * Every hero brings all battle-usable backpack slots, in the same slot order for every hero.
 * A slot is owned by the first group that actually uses it, so consumption across hero copies never
 * overlaps and can be subtracted separately at settlement.
 */
export function combatItemLoadout(slots: Array<InventorySlot | null>): {
  combatItemSlots: Array<InventorySlot | null>;
  combatItemSourceIndices: number[];
} {
  const selected = slots.flatMap((slot, index) => slot && slot.quantity > 0
    && getInventoryItem(slot.itemId).interactions.battleCharacterUse.function === "useCombatItem" ? [{ slot: { ...slot }, index }] : []);
  return {
    combatItemSlots: selected.map(({ slot }) => slot),
    combatItemSourceIndices: selected.map(({ index }) => index),
  };
}

/** Quality of level-3 medicine in arena medicine, matching the item bar of the standard battle fixture. */
export const ARENA_MEDICINE_QUALITY = 140;
/** Star level of wine in arena medicine (wine quality is the star level), the highest 13 stars. */
export const ARENA_MEDICINE_WINE_STAR = 13;

/** Arena medicine keeps only the strongest level-2 medicine of each kind: HP lvlian san (250), mana song jie (target level x 4 + 20), injury she dan (75). */
const ARENA_SECOND_TIER_MEDICINE_IDS: readonly string[] = ["lvlian_san", "song_jie", "she_dan"];

/**
 * Arena medicine: player battles (arena sparring) leave the backpack untouched, and every hero
 * brings all battle medicine from the item catalog in unlimited quantity.
 * "Unlimited" is spread over slots: each medicine fills the ten slots a group can enable at most,
 * each slot filled to the item's per-slot limit (non-stackable level-3 medicine one bottle per
 * slot, golden wound medicine five, wine two bottles, level-2 medicine twenty bottles).
 * So each bottle of non-stackable medicine used takes one more slot, while stackable medicine uses
 * up one slot before taking the next; each group still enables at most ten slots, limited by the
 * existing enable rules.
 * The returned slots have no backpack source: nothing is settled or deducted after battle, and each
 * hero's item bar is independent.
 */
export function arenaMedicineLoadout(): { combatItemSlots: Array<InventorySlot | null> } {
  const combatItemSlots = inventoryItems.flatMap((item): InventorySlot[] => {
    if (item.interactions.battleCharacterUse.function !== "useCombatItem" || item.combatEffect?.kind === "hidden-weapon") return [];
    if (SECOND_TIER_MEDICINE_IDS.includes(item.id) && !ARENA_SECOND_TIER_MEDICINE_IDS.includes(item.id)) return [];
    const quantity = item.stackable ? item.maxStack ?? 1 : 1;
    const quality = item.category === "wine" ? ARENA_MEDICINE_WINE_STAR : item.qualityBearing ? ARENA_MEDICINE_QUALITY : undefined;
    return Array.from({ length: COMBAT_CONSUMABLE_SLOT_COUNT }, () => ({ itemId: item.id, quantity, ...(quality === undefined ? {} : { quality }) }));
  });
  return { combatItemSlots };
}

/**
 * Whether this group cannot use the item bar slot: the group has already enabled ten slots and this
 * is a new one; or the item bar comes from the backpack and another group on the same team already
 * enabled that slot. Fixed item bars (such as system enemies or battles with fixed medicine) are
 * independent per hero and unaffected by other groups. `owners` are the item bar owners on the team.
 */
export function combatItemSlotBlocked(
  ownerId: string,
  owners: ReadonlyArray<{ id: string; combatItemActivated?: readonly number[]; combatItemsFromBackpack?: boolean }>,
  slotIndex: number,
): boolean {
  const owner = owners.find(entry => entry.id === ownerId);
  const own = owner?.combatItemActivated ?? [];
  if (own.includes(slotIndex)) return false;
  if (own.length >= COMBAT_CONSUMABLE_SLOT_COUNT) return true;
  return owner?.combatItemsFromBackpack === true && owners.some(entry => entry.id !== ownerId
    && entry.combatItemsFromBackpack === true && entry.combatItemActivated?.includes(slotIndex));
}

export function createCombatConsumableSlots(): Array<InventorySlot | null> {
  return [
    { itemId: "golden_wound_medicine", quantity: 5 },
    { itemId: "golden_wound_medicine", quantity: 2 },
    { itemId: "jade_recovery_medicine", quantity: 1, quality: 60 },
    { itemId: "jisheng_pill", quantity: 1, quality: 90 },
    { itemId: "cloud_wine", quantity: 1, quality: 10 },
    { itemId: "jade_toad_pill", quantity: 1, quality: 60 },
    { itemId: "jade_toad_pill", quantity: 1, quality: 60 },
    { itemId: "lingxin_pill", quantity: 1, quality: 80 },
    { itemId: "nine_turn_revival_pill", quantity: 1, quality: 80 },
    { itemId: "quemo_pill", quantity: 1, quality: 80 },
  ];
}

export function consumeInventorySlot(
  slots: Array<InventorySlot | null>,
  index: number,
): {
  slots: Array<InventorySlot | null>;
  item: InventoryItemDefinition;
  quality?: ItemQuality;
  remainingQuantity: number;
} | null {
  if (index < 0 || index >= slots.length) return null;
  const source = slots[index];
  if (!source) return null;
  const item = getInventoryItem(source.itemId);
  if (item.interactions.battleCharacterUse.function !== "useCombatItem" || source.quantity <= 0) return null;

  const durable = item.combatEffect?.kind === "hidden-weapon";
  const remainingUses = source.remainingUses;
  if (durable && (!Number.isInteger(remainingUses) || remainingUses! <= 0)) return null;
  const nextSlots = cloneSlots(slots);
  const remainingQuantity = durable ? source.quantity : source.quantity - 1;
  nextSlots[index] = durable ? { ...source, remainingUses: remainingUses! - 1 }
    : remainingQuantity > 0 ? { ...source, quantity: remainingQuantity } : null;
  return {
    slots: nextSlots,
    item,
    ...(source.quality === undefined ? {} : { quality: source.quality }),
    remainingQuantity,
  };
}

export function countInventoryItems(slots: Array<InventorySlot | null>): number {
  return slots.reduce((total, slot) => total + (slot?.quantity ?? 0), 0);
}

export function occupiedSlotCount(state: InventoryState): number {
  return state.slots.reduce((count, slot) => count + (slot ? 1 : 0), 0);
}

/** Puts one whole slot of items into another slot set as is: first tops up stackable slots of the same item, the rest goes into the first empty slot, appended if there is none. */
export function placeInventorySlot(state: InventoryState, slot: InventorySlot): InventoryState {
  const slots = cloneSlots(state.slots);
  const limit = stackLimit(slot.itemId);
  let remaining = slot.quantity;
  for (let index = 0; index < slots.length && remaining > 0; index += 1) {
    const existing = slots[index];
    if (!existing || !canStackSlots(slot, existing) || existing.quantity >= limit) continue;
    const added = Math.min(limit - existing.quantity, remaining);
    slots[index] = { ...existing, quantity: existing.quantity + added };
    remaining -= added;
  }
  if (remaining > 0) {
    const rest = { ...slot, quantity: remaining };
    const emptyIndex = slots.findIndex((entry) => entry === null);
    if (emptyIndex >= 0) slots[emptyIndex] = rest;
    else slots.push(rest);
  }
  return { slots };
}

export function countInventoryItem(state: InventoryState, itemId: string): number {
  getInventoryItem(itemId);
  return state.slots.reduce(
    (total, slot) => total + (slot?.itemId === itemId ? slot.quantity : 0),
    0,
  );
}

export function consumeInventoryItem(
  state: InventoryState,
  itemId: string,
  quantity = 1,
): InventoryState {
  const item = getInventoryItem(itemId);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error("消耗物品的数量必须是正整数。");
  }

  let remaining = quantity;
  const slots = cloneSlots(state.slots);
  for (let index = 0; index < slots.length && remaining > 0; index += 1) {
    const slot = slots[index];
    if (!slot || slot.itemId !== itemId) continue;
    const amount = item.stackable ? Math.min(slot.quantity, remaining) : 1;
    const nextQuantity = slot.quantity - amount;
    slots[index] = nextQuantity > 0 ? { ...slot, quantity: nextQuantity } : null;
    remaining -= amount;
  }

  if (remaining > 0) {
    throw new Error(`${item.label}数量不足。`);
  }
  return { slots };
}

export function consumeInventoryItemAt(state: InventoryState, index: number): InventoryState {
  if (!Number.isInteger(index) || index < 0 || index >= state.slots.length) {
    throw new Error("背包格子序号超出范围。");
  }
  const slot = state.slots[index];
  if (!slot) {
    throw new Error("该背包格子里没有物品。");
  }
  const slots = cloneSlots(state.slots);
  const quantity = slot.quantity - 1;
  slots[index] = quantity > 0 ? { ...slot, quantity } : null;
  return { slots };
}

/** Uses only one charge of the chosen card each time and removes the card when its charges run out. */
export function useTransformationCardAt(state: InventoryState, index: number): InventoryState {
  assertSourceSlotIndex(state, index);
  const slot = state.slots[index];
  if (!slot) throw new PlayerError("这个背包格子里没有物品。");
  const card = getInventoryItem(slot.itemId).transformationCard;
  if (!card) throw new PlayerError("这个物品不能作为变身卡使用。");
  const remaining = slot.remainingUses ?? card.maxUses;
  if (!Number.isInteger(remaining) || remaining < 1 || remaining > card.maxUses) {
    throw new Error("这张变身卡的剩余次数无效。");
  }
  const slots = cloneSlots(state.slots);
  slots[index] = remaining === 1 ? null : { ...slot, remainingUses: remaining - 1 };
  return { slots };
}

/** Treasure-map locations need the host's map grids, so the host passes the generator. */
export type TreasureMapTargetFn = (kind: TreasureMapKind) => TreasureMapTarget;

export function addInventoryItem(
  state: InventoryState,
  itemId: string,
  quantity = 1,
  quality?: ItemQuality,
  treasureMapTarget: TreasureMapTargetFn = () => { throw new Error("Treasure maps need a target generator."); },
): InventoryState {
  const item = getInventoryItem(itemId);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error("放入物品的数量必须是正整数。");
  }
  assertSlotQuality(item, quality);

  if (item.uniqueInBag) {
    if (state.slots.some(slot => slot?.itemId === itemId)) return state;
    quantity = 1;
  }
  const slots = cloneSlots(state.slots);
  const limit = item.maxStack ?? Number.POSITIVE_INFINITY;
  let remaining = quantity;
  if (item.stackable) {
    // First fill existing slots of the same item, then open new slots by the stack limit.
    for (let index = 0; index < slots.length && remaining > 0; index += 1) {
      const existing = slots[index];
      if (existing?.itemId !== itemId || existing.quality !== quality || existing.quantity >= limit) continue;
      const added = Math.min(limit - existing.quantity, remaining);
      slots[index] = { ...existing, quantity: existing.quantity + added };
      remaining -= added;
    }
  }

  while (remaining > 0) {
    const amount = item.stackable ? Math.min(remaining, limit) : 1;
    remaining -= amount;
    const slot: InventorySlot = {
      itemId,
      quantity: amount,
      ...(quality === undefined ? {} : { quality }),
      ...(item.transformationCard ? { remainingUses: item.transformationCard.maxUses } : {}),
      ...(item.combatEffect?.kind === "hidden-weapon" ? { remainingUses: HIDDEN_WEAPON_INITIAL_DURABILITY } : {}),
      // Each treasure map gained from rewards or exchanges generates its own treasure location.
      ...(item.treasureMapKind ? { target: treasureMapTarget(item.treasureMapKind) } : {}),
    };
    const emptyIndex = slots.findIndex((entry) => entry === null);
    if (emptyIndex >= 0) slots[emptyIndex] = slot;
    else slots.push(slot);
  }
  return { slots };
}

/** Adds one generated summon-equipment instance to an independent slot. */
export function addSummonEquipment(
  state: InventoryState,
  equipment: SummonEquipment,
): InventoryState {
  const expectedItemId = SUMMON_EQUIPMENT_ITEM_IDS[equipment.slot as SummonEquipmentSlot];
  if (!expectedItemId || equipment.itemId !== expectedItemId) {
    throw new Error("召唤兽装备的部位或物品 ID 无效。");
  }
  if (equipment.instanceId.trim() === "") {
    throw new Error("召唤兽装备缺少 instanceId。");
  }
  const item = getInventoryItem(equipment.itemId);
  if (item.category !== "equipment" || item.stackable) {
    throw new Error("召唤兽装备必须是不可堆叠的装备物品。");
  }

  const slots = cloneSlots(state.slots);
  const slot: InventorySlot = {
    itemId: equipment.itemId,
    quantity: 1,
    summonEquipment: cloneSummonEquipment(equipment),
  };
  const emptyIndex = slots.findIndex((entry) => entry === null);
  if (emptyIndex >= 0) slots[emptyIndex] = slot;
  else slots.push(slot);
  return { slots };
}

function compareSlots(left: InventorySlot, right: InventorySlot): number {
  const leftItem = getInventoryItem(left.itemId);
  const rightItem = getInventoryItem(right.itemId);
  return categoryRank[leftItem.category] - categoryRank[rightItem.category]
    || leftItem.label.localeCompare(rightItem.label, "zh-CN")
    || (left.quality ?? 0) - (right.quality ?? 0)
    || left.itemId.localeCompare(right.itemId);
}
function cloneSlots(slots: Array<InventorySlot | null>): Array<InventorySlot | null> {
  return slots.map((slot) => slot ? {
    ...slot,
    ...(slot.target ? { target: { mapId: slot.target.mapId, cell: [...slot.target.cell] as [number, number] } } : {}),
    ...(slot.summonEquipment ? { summonEquipment: cloneSummonEquipment(slot.summonEquipment) } : {}),
  } : null);
}

function cloneInventoryState(state: InventoryState): InventoryState {
  return { slots: cloneSlots(state.slots) };
}

function assertSlotIndex(index: number): void {
  if (!Number.isInteger(index) || index < 0) {
    throw new Error("背包格子无效：" + index + "。");
  }
}
function assertSourceSlotIndex(state: InventoryState, index: number): void {
  assertSlotIndex(index);
  if (index >= state.slots.length) {
    throw new Error(`来源背包格子无效：${index}。`);
  }
}

function ensureSlotIndex(slots: Array<InventorySlot | null>, index: number): void {
  while (slots.length <= index) {
    slots.push(null);
  }
}
