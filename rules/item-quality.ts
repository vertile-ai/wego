import { gemItemId, type GemKind } from "./equipment-gems";
import { GUIXU_KINDS, GUIXU_MAX_STAR, guixuProofItemId } from "./guixu-catalog";
import { MAX_STAR_STONE_LEVEL, starStoneItemId } from "./equipment-affixes";
import { SUMMON_ADORNMENT_ITEMS } from "./summon-adornments";
import { SUMMON_SKILL_CATALOG } from "./summon-skill-catalog";

/** Item quality from low to high; items without an entry have no quality color. */
export type ItemQualityName = "普通" | "优秀" | "精良" | "史诗" | "传说";

/**
 * WEGO setting: silver value steps follow the partner token prices (30k, 60k, 100k, 200k), each lower bound relaxed a little so
 * that items priced just under a step keep the quality of their peers.
 */
export function itemQualityOfValue(silver: number): ItemQualityName | undefined {
  return silver >= 200_000 ? "传说" : silver >= 90_000 ? "史诗" : silver >= 45_000 ? "精良" : silver >= 20_000 ? "优秀" : undefined;
}

/** Items graded one by one (WEGO setting), because they have no price or their price understates what they do. */
const NAMED: Record<Exclude<ItemQualityName, "普通">, readonly string[]> = {
  传说: [
    "immortal_beast_core", "divine_beast_core", "jiuxiao_fragment", "super_growth_fruit", "super_gushen_pill", "glutinous_rice_cake",
    "nascent_spirit_essence", "nascent_spirit_adornment", "shark_mount_essence", "guaranteed_passive_charm", "guaranteed_rage_ability_charm",
    "soul_wash_pill",
  ],
  史诗: [
    "immortal_beast_spirit", "divine_beast_spirit", "immortal_beast_core_fragment", "divine_beast_core_fragment", "summon_skill_book_potential",
    "rare_linglong_flower", "mount_flight_scroll", "character_bond_token", "soul_wash_dew",
  ],
  精良: [
    "nascent_spirit_fruit", "gushen_pill", "linglong_flower_6", "equipment_affix_reroll_stone", "dragon_soul_pack",
    "summon_equipment_collar", "summon_equipment_armor",
  ],
  优秀: [
    "soul_fruit", "elf_heart", "rune_yunling_stone", "character_rune_fragment_pack", "linglong_flower_4", "linglong_flower_5", "small_dragon_soul_pack",
    "myriad-spirit-sand", "advanced_treasure_map", "formation_skill_book", "activity_lottery_ticket", "talisman_reset_pill_3", "talisman_reset_pill_4",
  ],
};

/** The best advanced books by price; other advanced books are one step lower. */
const TOP_ADVANCED_BOOKS = new Set(["summon_skill_book_advanced-critical", "summon_skill_book_advanced-invisibility", "summon_skill_book_advanced-lifesteal"]);
const GEM_KINDS: readonly GemKind[] = ["sun", "moon", "ruby", "black", "relic", "mystery", "blue", "red", "yellow", "green"];
const GEM_MAX_RANK = 12;
const STAR_QUALITIES: readonly ItemQualityName[] = ["普通", "优秀", "精良", "史诗", "传说"];

/** Gems and star radiance stones, by rank. */
function rankQuality(rank: number): ItemQualityName | undefined {
  return rank >= 10 ? "传说" : rank === 9 ? "史诗" : rank >= 7 ? "精良" : rank >= 4 ? "优秀" : undefined;
}

const qualities = new Map<string, ItemQualityName>();
const assign = (itemId: string, quality: ItemQualityName | undefined) => { if (quality) qualities.set(itemId, quality); };

for (const item of SUMMON_ADORNMENT_ITEMS) assign(item.id, itemQualityOfValue(item.price));
for (const skill of Object.values(SUMMON_SKILL_CATALOG)) {
  assign(skill.bookItemId, skill.special ? "传说" : skill.tier === "normal" ? "优秀" : TOP_ADVANCED_BOOKS.has(skill.bookItemId) ? "史诗" : "精良");
}
for (const kind of GEM_KINDS) for (let rank = 1; rank <= GEM_MAX_RANK; rank++) assign(gemItemId(kind, rank), rankQuality(rank));
for (let level = 1; level <= MAX_STAR_STONE_LEVEL; level++) assign(starStoneItemId(level), rankQuality(level));
for (const kind of GUIXU_KINDS) for (let star = 1; star <= GUIXU_MAX_STAR; star++) assign(guixuProofItemId(kind.id, star), STAR_QUALITIES[star - 1]);
for (const [quality, itemIds] of Object.entries(NAMED)) for (const itemId of itemIds) assign(itemId, quality as ItemQualityName);

/** Quality of an item, or undefined when it has none. Medicine and wine are graded by the client from their tier and star level. */
export function itemQuality(itemId: string): ItemQualityName | undefined {
  return qualities.get(itemId)
    ?? (itemId.startsWith("formation_book_") ? "优秀" : itemId.startsWith("transform_") && itemId.endsWith("_mutated") ? "优秀" : undefined);
}
