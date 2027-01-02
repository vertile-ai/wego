import { AFFIX_REROLL_STONE_ITEM_ID, AFFIX_REROLL_STONE_PRICE, EQUIPMENT_AFFIXES_ENABLED, isEquipmentAffixMaterial, MAX_STAR_STONE_LEVEL, starStoneItemId } from "./equipment-affixes";
import { craftingMaterials, type CraftingMaterialDefinition } from "./equipment-crafting";
import { gemDefinitions, gemItemId, MAX_GEM_RANK } from "./equipment-gems";

// Permanent ids: eight slots per level. After the six equipment-spirit kinds, the last two slots belong to the retired forge_ and rune_ materials and stay reserved.
const SPIRIT_SLOTS = ["weapon", "headwear", "armor", "necklace", "belt", "boots"];
// Gem ids must not collide with existing material ids; the original six ids stay stable.
const GEM_ENTITY_IDS: Record<string, number> = {
  sun: 12083, moon: 12093, ruby: 12103, black: 12113, relic: 12123, mystery: 12133,
  blue: 12900, red: 12910, yellow: 12920, green: 12930,
};
const ENHANCED_ENTITY_IDS: Record<string, number> = {
  moonstone_cloth: 12080,
  sunstone_weapon: 12081,
  clearstone_jewel: 12082,
  purple_stone: 12170,
};

// Added after the level-119 cap: level 100 and 110 spirits, level 10-11 star stones and tier 11-12 gems use free id ranges; old ids do not change.
const HIGH_SPIRIT_ENTITY_BASE = 12940;
// Levels 120 to 150: the ids after the gems run into the summon skill books at 13000, so these use a free range.
const TOP_SPIRIT_ENTITY_BASE = 16200;
const HIGH_STAR_STONE_ENTITY_BASE = 12946;
const HIGH_GEM_ENTITY_BASE = 12960;

function materialEntityId(itemId: string): number {
  if (itemId === AFFIX_REROLL_STONE_ITEM_ID) return 10021;
  if (itemId.startsWith("star_radiance_stone_")) {
    const level = Number(itemId.split("_")[3]);
    return level <= 9 ? 10021 + level : HIGH_STAR_STONE_ENTITY_BASE + level;
  }
  if (itemId.startsWith("spirit_")) {
    const [, slot, level] = itemId.split("_");
    if (Number(level) >= 120) return TOP_SPIRIT_ENTITY_BASE + (Number(level) - 120) / 10 * 8 + SPIRIT_SLOTS.indexOf(slot!);
    if (Number(level) >= 100) return HIGH_SPIRIT_ENTITY_BASE + (Number(level) - 100) / 10 * 8 + SPIRIT_SLOTS.indexOf(slot!);
    return 12000 + Number(level) / 10 * 8 + SPIRIT_SLOTS.indexOf(slot!);
  }
  if (itemId.startsWith("gem_")) {
    const [, kind, rank] = itemId.split("_");
    if (Number(rank) > 10) return HIGH_GEM_ENTITY_BASE + gemDefinitions.findIndex((gem) => gem.kind === kind) * 2 + Number(rank) - 11;
    return GEM_ENTITY_IDS[kind!]! + Number(rank) - 1;
  }
  return ENHANCED_ENTITY_IDS[itemId]!;
}

const GEM_SLOT_NAMES: Record<string, string> = { weapon: "武器", headwear: "头盔", armor: "衣服", necklace: "项链", belt: "腰带", boots: "鞋子" };
const GEM_STAT_NAMES: Partial<Record<string, string>> = {
  physicalAttack: "攻击", physicalDefense: "防御", maxHp: "气血上限", speed: "速度", spiritualPower: "灵力", maxMp: "魔法上限",
  waterAbsorbChanceBps: "水系吸收几率", fireAbsorbChanceBps: "火系吸收几率", thunderAbsorbChanceBps: "雷系吸收几率", earthAbsorbChanceBps: "土系吸收几率",
};

function gemDescription(gem: typeof gemDefinitions[number]): string {
  const amount = gem.valuePerItemLevel ? "装备等级" : String(gem.stat).endsWith("Bps") ? `${gem.value / 100}%` : String(gem.value);
  return [
    `【镶嵌部位】${gem.slots.map(slot => GEM_SLOT_NAMES[slot]).join("、")}`,
    `【效果】每镶成一段，${GEM_STAT_NAMES[gem.stat] ?? gem.stat}+${amount}`,
    "【镶嵌规则】逐颗镶入一级宝石累积成段；装备每10级可多镶一段，一件装备最多镶两种宝石",
  ].join("#r");
}

/** Item definitions for all equipment materials; while affixes are disabled, refining stones and star stones stay here so items players already own do not become unknown items. */
export const equipmentMaterialItems = ([
  ...craftingMaterials,
  { itemId: AFFIX_REROLL_STONE_ITEM_ID, label: "词条洗炼石", price: AFFIX_REROLL_STONE_PRICE, iconImage: "res://assets/items/icons/affix-reroll-stone.webp" },
  ...Array.from({ length: MAX_STAR_STONE_LEVEL }, (_, index) => ({
    itemId: starStoneItemId(index + 1), label: `${index + 1}级星辉石`, price: 1_000 * 3 ** index,
    iconImage: "res://assets/items/mhxy/star-radiance-stone.webp",
  })),
  ...gemDefinitions.flatMap((gem) => Array.from({ length: MAX_GEM_RANK }, (_, index) => ({
    itemId: gemItemId(gem.kind, index + 1),
    label: `${index + 1}级${gem.label}`,
    description: gemDescription(gem),
    // Starting price of a level-1 gem: moonstone and black gem 800, others 400. Higher-level gems are kept only for existing saves and are no longer sold.
    price: (gem.kind === "moon" || gem.kind === "black" ? 800 : 400) * 2 ** index,
  }))),
] as CraftingMaterialDefinition[]).map((material) => ({
  ...material,
  entityId: material.entityId ?? materialEntityId(material.itemId),
}));

/** Equipment materials actually sold and droppable; while affixes are disabled, excludes refining stones and star stones. */
export const equipmentMaterialShop = equipmentMaterialItems
  .filter((material) => EQUIPMENT_AFFIXES_ENABLED || !isEquipmentAffixMaterial(material.itemId))
  // Only level-1 gems are sold; higher tiers are built by socketing level-1 gems one by one. Old item definitions for level 2+ stay for existing saves.
  .filter((material) => !/^gem_[a-z]+_([2-9]|\d{2,})$/.test(material.itemId));
