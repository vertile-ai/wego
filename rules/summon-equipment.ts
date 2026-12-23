import { drawUniformInt, type Uint32Source } from "./probability";
import { SUMMON_SKILL_CATALOG, SUMMON_SKILL_NAMES, type SummonSkillDefinition, type SummonSkillId } from "./summon-skill-catalog";
import { SUMMON_NEGATIVE_SKILL_IDS } from "./summon-rating";
import type { AbilityId } from "./types";

/** The three summon equipment slots, matching the native client. */
export const SUMMON_EQUIPMENT_SLOTS = ["collar", "armor", "talisman"] as const;
export type SummonEquipmentSlot = typeof SUMMON_EQUIPMENT_SLOTS[number];
export type SummonEquipmentTier = 1 | 2 | 3 | 4;
export type CraftableSummonEquipmentSlot = Exclude<SummonEquipmentSlot, "talisman">;

/** Displayable skill kind for item panels. */
export type SummonEquipmentSkillKind = "low" | "high" | "single" | "group";

export interface SummonEquipmentSkill {
  label: string;
  kind: SummonEquipmentSkillKind;
  skillId?: SummonSkillId;
  abilityId?: AbilityId;
}

export type SummonEquipmentStats = Partial<Record<CollarBaseStat, number>>;

export interface SummonEquipment {
  /** Unique instance identity; two otherwise identical items remain distinct. */
  instanceId: string;
  /** Stable inventory catalog ID for the slot family. */
  itemId: string;
  slot: SummonEquipmentSlot;
  referenceName: string;
  baseStats: SummonEquipmentStats;
  /** Only talismans use a four-tier skill rule; other slots omit this field. */
  tier?: SummonEquipmentTier;
  skills?: SummonEquipmentSkill[];
}

export function cloneSummonEquipment(item: SummonEquipment): SummonEquipment {
  const { instanceId, itemId, slot, referenceName, tier, skills } = item;
  const baseStats = { ...item.baseStats };
  // Old armor stored floor(roll * 8 / 5). The removed field identifies that format.
  if (slot === "armor" && "greenStats" in item && baseStats.defense !== undefined) {
    baseStats.defense = Math.ceil(baseStats.defense * 5 / 8);
  }
  return { instanceId, itemId, slot, referenceName, baseStats,
    ...(tier === undefined ? {} : { tier }), ...(skills && { skills: skills.map(skill => ({ ...skill })) }) };
}

export interface RollSummonEquipmentOptions {
  slot?: SummonEquipmentSlot;
  tier?: SummonEquipmentTier;
  /** Collar base stat type, chosen by the player when forging and inherited from the main piece when combining. */
  baseStat?: CollarBaseStat;
}

export const SUMMON_EQUIPMENT_ITEM_IDS: Record<SummonEquipmentSlot, string> = {
  collar: "summon_equipment_collar",
  armor: "summon_equipment_armor",
  talisman: "summon_equipment_talisman",
};

/** Public material for the slot; random stats still follow WEGO rules. */
export const SUMMON_TALISMAN_REFERENCE_SOURCE = "https://htz.duoyi.com/news/news_28276.shtm";

const SUMMON_EQUIPMENT_REFERENCE_NAMES: Record<SummonEquipmentSlot, string> = {
  collar: "召唤兽项圈",
  armor: "召唤兽铠甲",
  talisman: "召唤兽护符",
};

const TALISMAN_TIER_NAMES: Record<SummonEquipmentTier, string> = {
  1: "星光护符",
  2: "月光护符",
  3: "阳光护符",
  4: "银河加护",
};

// Passive slots follow the catalog, excluding special skills, elemental weaknesses and Sluggish.
function isTalismanPassive(entry: SummonSkillDefinition): boolean {
  return entry.kind === "passive" && !entry.special && !SUMMON_NEGATIVE_SKILL_IDS.includes(entry.id);
}
const equippablePassives = Object.values(SUMMON_SKILL_CATALOG).filter(isTalismanPassive);
export const SUMMON_EQUIPMENT_LOW_SKILLS: readonly SummonSkillId[] = equippablePassives.filter(entry => entry.tier === "normal").map(entry => entry.id);
export const SUMMON_EQUIPMENT_HIGH_SKILLS: readonly SummonSkillId[] = equippablePassives.filter(entry => entry.tier === "advanced").map(entry => entry.id);

/** The same-name low-tier skill of an advanced skill (advanced agility -> agility, advanced divine revival -> divine revival). */
function lowVersionOf(high: SummonSkillId): SummonSkillId {
  return (high === "divine-blessing" ? "basic-divine-blessing" : high.replace(/^advanced-/, "")) as SummonSkillId;
}

/** Exclude duplicates, lower versions of the same skill and the Ghost/Blessing conflict. */
export function talismanLowPassives(first: SummonSkillId): readonly SummonSkillId[] {
  const base = lowVersionOf(first);
  return SUMMON_EQUIPMENT_LOW_SKILLS.filter(skill =>
    skill !== base && !(base === "basic-divine-blessing" && skill === "ghost") && !(base === "ghost" && skill === "basic-divine-blessing"));
}

export const SINGLE_SPELLS = [
  { skillId: "blaze" as const, abilityId: "summon_blaze" as const },
  { skillId: "water-attack" as const, abilityId: "summon_water_attack" as const },
  { skillId: "earth-attack" as const, abilityId: "summon_earth_attack" as const },
  { skillId: "thunder-strike" as const, abilityId: "summon_thunder_strike" as const },
] as const;

// Tiers 2 and 4 share four group spells and one physical attack.
export const GROUP_ATTACKS = [
  { skillId: "surging-waves", abilityId: "summon_surging_waves" },
  { skillId: "thunder-nine-heavens", abilityId: "summon_thunder_nine_heavens" },
  { skillId: "red-lotus-fire", abilityId: "summon_red_lotus_fire" },
  { skillId: "landslide", abilityId: "summon_landslide" },
  { skillId: "sword-qi-burst", abilityId: "summon_sword_qi_burst" },
] as const;

// The regular-server book table lists the four elemental single attacks as low skills.
function talismanPartners(tier: SummonEquipmentTier, first: SummonSkillId): SummonSkillId[] {
  const partners = [...talismanLowPassives(first), ...SINGLE_SPELLS.map(skill => skill.skillId)];
  if (tier === 2 || tier === 4) partners.push(...GROUP_ATTACKS.map(skill => skill.skillId));
  return partners;
}

function talismanSkill(skillId: SummonSkillId): SummonEquipmentSkill {
  const label = SUMMON_SKILL_NAMES[skillId];
  if (SUMMON_EQUIPMENT_HIGH_SKILLS.includes(skillId)) return { kind: "high", skillId, label };
  if (SUMMON_EQUIPMENT_LOW_SKILLS.includes(skillId)) return { kind: "low", skillId, label };
  for (const [kind, attacks] of [["single", SINGLE_SPELLS], ["group", GROUP_ATTACKS]] as const) {
    const attack = attacks.find(s => s.skillId === skillId);
    if (attack) return { kind, label, ...attack };
  }
  throw new Error(`护符池没有技能 ${skillId}`);
}

export function assertTalismanPair(tier: SummonEquipmentTier, skills: readonly SummonEquipmentSkill[]): void {
  const first = skills.find(s => s.kind === (tier <= 2 ? "low" : "high"));
  const second = skills.find(s => s !== first);
  if (skills.length !== 2 || !first?.skillId || !second?.skillId || !talismanPartners(tier, first.skillId).includes(second.skillId)) {
    throw new Error(`${TALISMAN_TIER_NAMES[tier]}不能携带这组技能。`);
  }
}

/** Presets default to tiers 1/3 for passives and 2/4 for attacks unless a tier is specified. */
export function selectedTalisman(instanceId: string, ids: readonly SummonSkillId[], requestedTier?: SummonEquipmentTier): SummonEquipment {
  const skills = ids.map(talismanSkill);
  const high = skills.some(s => s.kind === "high");
  const active = skills.some(s => s.kind === "single" || s.kind === "group");
  const tier = requestedTier ?? (high ? (active ? 4 : 3) : (active ? 2 : 1));
  assertTalismanPair(tier, skills);
  return { instanceId, itemId: SUMMON_EQUIPMENT_ITEM_IDS.talisman, slot: "talisman", referenceName: TALISMAN_TIER_NAMES[tier],
    tier, skills, baseStats: {} };
}

export function rollSummonEquipment(
  source: Uint32Source,
  instanceId: string,
  options: RollSummonEquipmentOptions = {},
): SummonEquipment {
  if (typeof instanceId !== "string" || instanceId.trim() === "") {
    throw new Error("召唤兽装备缺少 instanceId。");
  }

  const slot = options.slot ?? choose(source, SUMMON_EQUIPMENT_SLOTS);
  const itemId = SUMMON_EQUIPMENT_ITEM_IDS[slot];
  if (!itemId) throw new Error(`未知的召唤兽装备部位：${slot}。`);

  if (slot === "talisman") {
    const tier = options.tier ?? (drawUniformInt(source, 4) + 1) as SummonEquipmentTier;
    if (!isSummonEquipmentTier(tier)) throw new Error("护符等级必须为一至四级。");
    const first = choose(source, tier <= 2 ? SUMMON_EQUIPMENT_LOW_SKILLS : SUMMON_EQUIPMENT_HIGH_SKILLS);
    return selectedTalisman(instanceId, [first, choose(source, talismanPartners(tier, first))], tier);
  }

  return {
    instanceId,
    itemId,
    slot,
    referenceName: SUMMON_EQUIPMENT_REFERENCE_NAMES[slot],
    baseStats: rollBaseStats(source, slot, options.baseStat),
  };
}

/** Convenience argument order for code that starts with a generated ID. */
export function createSummonEquipment(
  instanceId: string,
  source: Uint32Source,
  options: RollSummonEquipmentOptions = {},
): SummonEquipment {
  return rollSummonEquipment(source, instanceId, options);
}

export function isSummonEquipmentSlot(value: unknown): value is SummonEquipmentSlot {
  return SUMMON_EQUIPMENT_SLOTS.some(slot => slot === value);
}

export function isSummonEquipmentTier(value: unknown): value is SummonEquipmentTier {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

/** Collars and armor each exist in one kind only in the whole game, so forging uses only this one equipment spirit. */
export const SUMMON_EQUIPMENT_SPIRIT_ID = "summon_equipment_spirit";

export function talismanResetPillId(tier: SummonEquipmentTier): string {
  return `talisman_reset_pill_${tier}`;
}

/** Only materials are sold; talismans are obtained through reward drops. */
export const summonEquipmentMaterialShop = [
  {
    entityId: 12303,
    itemId: SUMMON_EQUIPMENT_SPIRIT_ID,
    label: "召唤兽装备灵",
    price: 3_200,
    description: "打造项圈、铠甲，每次消耗一个；已有装备通过两件同部位装备合成刷新属性。任何等级的召唤兽都能穿戴。",
  },
  ...([1, 2, 3, 4] as const).map((tier) => ({
    entityId: 12303 + tier,
    itemId: talismanResetPillId(tier),
    label: `${tier}级护符重置丹`,
    price: 1_000 * 2 ** (tier - 1),
    description: `重置一个${tier}级护符的两项技能，不改变护符等级。`,
  })),
];

/**
 * The player picks the collar base stat type when forging, and the value is random within that
 * type's range (in the reference game the level-4 collar Nanming Lihuo lets the player pick the
 * stat type with a right click, and the chosen value is rolled within a range; the four type
 * ranges follow the reference game's Nanming Lihuo, as supplied for WEGO). Rerolling by
 * combining keeps the type; collars from prize pools and treasure maps get a random type.
 */
export const COLLAR_BASE_STATS = {
  damage: { label: "攻击", range: [37, 53] },
  spirit: { label: "灵力", range: [22, 33] },
  speed: { label: "速度", range: [22, 33] },
  defense: { label: "防御", range: [23, 40] },
} as const satisfies Record<string, { label: string; range: readonly [number, number] }>;
export type CollarBaseStat = keyof typeof COLLAR_BASE_STATS;

export function isCollarBaseStat(value: unknown): value is CollarBaseStat {
  return typeof value === "string" && Object.hasOwn(COLLAR_BASE_STATS, value);
}

/** Unscaled defense range. Exact retail limits remain unverified. */
export const ARMOR_DEFENSE_RANGE = [24, 72] as const;

function rollBaseStats(source: Uint32Source, slot: Exclude<SummonEquipmentSlot, "talisman">, baseStat: CollarBaseStat | undefined): SummonEquipmentStats {
  if (slot === "armor") {
    const [minimum, maximum] = ARMOR_DEFENSE_RANGE;
    return { defense: minimum + drawUniformInt(source, maximum - minimum + 1) };
  }
  // Nobody picks a type for collars from prize pools or treasure maps, so pick one at random.
  const key = baseStat ?? choose(source, Object.keys(COLLAR_BASE_STATS) as CollarBaseStat[]);
  const [minimum, maximum] = COLLAR_BASE_STATS[key].range;
  return { [key]: minimum + drawUniformInt(source, maximum - minimum + 1) };
}

function choose<T>(source: Uint32Source, values: readonly T[]): T {
  if (values.length === 0) throw new Error("召唤兽装备的随机池为空。");
  return values[drawUniformInt(source, values.length)]!;
}

/** Used by tests and validation code without relying on naming conventions. */
export function assertSummonEquipmentSkill(skill: SummonEquipmentSkill): void {
  // Match both IDs and the slot before accepting an active skill, including Sword Qi.
  if (skill.kind === "single" || skill.kind === "group") {
    const pool = skill.kind === "single" ? SINGLE_SPELLS : GROUP_ATTACKS;
    if (pool.some(entry => entry.skillId === skill.skillId && entry.abilityId === skill.abilityId)) return;
  }
  // Old talismans may carry skills later banned from talismans, such as xianshengduoren, a thunder weakness, or fanjiangdaohai: equipped ones keep working but cannot be put on again; a reset pill or the three-in-one reroll can replace them.
  if (skill.skillId && (SUMMON_SKILL_CATALOG[skill.skillId]?.special || SUMMON_NEGATIVE_SKILL_IDS.includes(skill.skillId))) {
    throw new Error(`${SUMMON_SKILL_NAMES[skill.skillId]}是特殊技能，不能出现在召唤兽护符上；请用同级护符重置丹重置技能。`);
  }
  if (skill.kind === "low" || skill.kind === "high") {
    const pool = skill.kind === "low" ? SUMMON_EQUIPMENT_LOW_SKILLS : SUMMON_EQUIPMENT_HIGH_SKILLS;
    if (!skill.skillId || skill.abilityId !== undefined || !pool.includes(skill.skillId)) {
      throw new Error("召唤兽装备的被动技能无效。");
    }
    return;
  }
  throw new Error("召唤兽护符的主动技能无效。");
}
