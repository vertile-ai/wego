import data from "./data/dragon-tripod.json";
import { realmSatisfies, type PlayerRealm } from "./world/experience-curve";

/**
 * Pure rules for the dragon tripod (native internal name "pet rune stone"): dragon rune and soul skill catalogs, tier
 * experience, slot unlocks, and the attributes a dragon vein gives to a summon. Catalog values come from reference client
 * data table 04252; tier experience, training counts and dragon soul prices are WEGO settings.
 */

export type DragonRuneColor = "chiyan" | "houtu" | "canghai" | "chaos";
export const DRAGON_RUNE_SLOT_COLORS = ["chiyan", "houtu", "canghai"] as const;
export type DragonRuneSlotColor = typeof DRAGON_RUNE_SLOT_COLORS[number];

export interface DragonRuneDefinition {
  id: number;
  name: string;
  color: DragonRuneColor;
  level: number;
  attributeType: number;
  value: number;
  icon: number;
}

export interface DragonSoulSkillDefinition {
  id: number;
  name: string;
  unlockPhase: number;
  description: string;
}

export const DRAGON_RUNES: readonly DragonRuneDefinition[] = data.runes as DragonRuneDefinition[];
export const DRAGON_SOUL_SKILLS: readonly DragonSoulSkillDefinition[] = [...data.soulSkills]
  .sort((left, right) => left.unlockPhase - right.unlockPhase || left.id - right.id);
const ATTRIBUTES = new Map(data.attributes.map(entry => [entry.type, entry]));

export const DRAGON_RUNE_COLOR_LABELS: Record<DragonRuneColor, string> = {
  chiyan: "赤炎", houtu: "厚土", canghai: "沧海", chaos: "混沌",
};

export function dragonRuneDefinition(id: unknown): DragonRuneDefinition | undefined {
  return DRAGON_RUNES.find(rune => rune.id === id);
}

export function dragonSoulSkill(id: unknown): DragonSoulSkillDefinition | undefined {
  return DRAGON_SOUL_SKILLS.find(skill => skill.id === id);
}

/** Native UI string format: "attack+4", "single-target physical damage+1%". */
export function dragonRuneAttributeText(rune: Pick<DragonRuneDefinition, "attributeType" | "value">): string {
  const attribute = ATTRIBUTES.get(rune.attributeType);
  if (!attribute) return `未知属性+${rune.value}`;
  return `${attribute.name}+${rune.value}${attribute.percent ? "%" : ""}`;
}

// ---- Tiers and training (WEGO setting) ----

export const DRAGON_TRIPOD_MAX_PHASE = 15;
export const DRAGON_TRIPOD_PRACTICE_EXPERIENCE = 100;
export const DRAGON_TRIPOD_DAILY_PRACTICE = 10;
export const DRAGON_TRIPOD_PRACTICE_CAP = 70;
export const DRAGON_TRIPOD_UNLOCK_LEVEL = 60;

export function dragonTripodPhaseCaps(level: number, realm: PlayerRealm = "mortal"): { normal: number; breakthrough: number } {
  if (level >= 130 && realmSatisfies(realm, "ascended")) {
    return { normal: DRAGON_TRIPOD_MAX_PHASE, breakthrough: DRAGON_TRIPOD_MAX_PHASE };
  }
  if (level >= 110) return { normal: 11, breakthrough: 12 };
  if (level >= 90) return { normal: 7, breakthrough: 9 };
  if (level >= DRAGON_TRIPOD_UNLOCK_LEVEL) return { normal: 4, breakthrough: 6 };
  return { normal: 0, breakthrough: 0 };
}

export function dragonTripodPhaseExperience(phase: number, level: number, realm: PlayerRealm): number {
  const base = 1_360 * phase;
  return phase > dragonTripodPhaseCaps(level, realm).normal ? base * 2 : base;
}

// ---- Slot unlocks (native NEXT_DEBLOCKING: index i is tier i+1) ----

const SLOT_UNLOCK_PHASES: Record<DragonRuneSlotColor | "chaos", readonly number[]> = {
  chiyan: [1, 4, 7, 10, 13],
  houtu: [2, 5, 8, 11, 14],
  canghai: [3, 6, 9, 12, 15],
  chaos: [3, 8, 11, 13],
};
export const DRAGON_RUNE_SLOT_COUNT = 5;
export const DRAGON_CHAOS_SLOT_COUNT = 4;

export function dragonSlotUnlockPhase(color: DragonRuneSlotColor | "chaos", index: number): number {
  return SLOT_UNLOCK_PHASES[color][index] ?? Number.POSITIVE_INFINITY;
}

export function dragonUnlockedSlotCount(color: DragonRuneSlotColor | "chaos", phase: number): number {
  return SLOT_UNLOCK_PHASES[color].filter(unlock => unlock <= phase).length;
}

/**
 * Tier 1 unlocks the first dragon vein and tier 5 the second. The reference game also sells six more; WEGO opens them for free
 * at tier 5, eight in total (WEGO setting: extra vein pages for physical, single-target magic, group magic, speed shield and
 * last-speed shield builds, one page each).
 */
export const DRAGON_EXTRA_PAGES = 6;
export function dragonPageCount(phase: number): number {
  return phase >= 5 ? 2 + DRAGON_EXTRA_PAGES : phase >= 1 ? 1 : 0;
}

export function dragonChaosLockLimit(chaosCount: number): number {
  return Math.max(0, Math.min(2, chaosCount - 1));
}

// ---- Dragon soul prices (WEGO setting) ----

/** Per the native description, a dragon soul pack gives 600 and a small pack 100 dragon souls; dragon souls come mainly from these two items, granted by Panlong Zhenzhu. */
export const DRAGON_SOUL_PACK_ITEMS = { dragon_soul_pack: 600, small_dragon_soul_pack: 100 } as const;
/** Sell price multiplies by 4 per level, matching the merge ratio. */
export const DRAGON_RUNE_SELL_SOUL: Record<number, number> = { 1: 10, 2: 40, 3: 160, 4: 640 };
/** Dragon souls buy a three-color dragon rune of a chosen color and level with random attributes; also x4 per level, so buying high directly costs the same as buying low and merging. */
export const DRAGON_RUNE_EXCHANGE_SOUL: Record<number, number> = { 1: 100, 2: 400, 3: 1_600, 4: 6_400 };
export const DRAGON_COMPOSE_COUNT = 4;
export const DRAGON_CHAOS_RESET_SOUL = 200;
/** Lock fee grows exponentially with the lock count: 300 x 5^(locks - 1); one lock 300, two locks 1500. */
export const DRAGON_CHAOS_LOCK_BASE_SOUL = 300;
export const DRAGON_CHAOS_LOCK_GROWTH = 5;
export function dragonChaosResetCost(lockedCount: number): number {
  return DRAGON_CHAOS_RESET_SOUL
    + (lockedCount > 0 ? DRAGON_CHAOS_LOCK_BASE_SOUL * DRAGON_CHAOS_LOCK_GROWTH ** (lockedCount - 1) : 0);
}
export const DRAGON_CHAOS_ADVANCED_SILVER = 3_750;
export const DRAGON_CHAOS_LEVEL_TWO_CHANCE_BPS = 2_000;
export const DRAGON_JADE_REFINE_SOUL = 1_000;
/** A soul jade carries its own dragon souls; replacing does not refund them, smelting refunds the remainder. */
export const DRAGON_JADE_SOUL = 600;

/** Native refining exclusions: Shunji, Shunfa and Shunyin exclude each other; Qianxi and Shunyin exclude each other. */
const EXCLUSIVE_SOUL_SKILL_GROUPS: readonly (readonly number[])[] = [[6503, 6504, 6518], [6515, 6518]];

export function dragonSoulSkillConflict(first: number, second: number): string | undefined {
  if (EXCLUSIVE_SOUL_SKILL_GROUPS[0]!.includes(first) && EXCLUSIVE_SOUL_SKILL_GROUPS[0]!.includes(second)) {
    return "瞬击、瞬法、瞬隐不能同时存在，请搭配其他魂技进行炼化。";
  }
  if (EXCLUSIVE_SOUL_SKILL_GROUPS[1]!.includes(first) && EXCLUSIVE_SOUL_SKILL_GROUPS[1]!.includes(second)) {
    return "潜袭、瞬隐不能同时存在，请搭配其他魂技进行炼化。";
  }
  return undefined;
}

export function chaosRunesForLevel(level: number): DragonRuneDefinition[] {
  return DRAGON_RUNES.filter(rune => rune.color === "chaos" && rune.level === level);
}

export function rollChaosRune(randomInt: (exclusiveMaximum: number) => number): number {
  const level = randomInt(10_000) < DRAGON_CHAOS_LEVEL_TWO_CHANCE_BPS ? 2 : 1;
  const pool = chaosRunesForLevel(level);
  return pool[randomInt(pool.length)]!.id;
}

// ---- Summon attributes after a dragon vein is attached ----

/** Attribute bonuses count toward the summon's actual panel, which battle uses directly. */
export interface DragonRunePanelBonuses {
  attack: number;
  spirit: number;
  speed: number;
  mp: number;
  defense: number;
  hp: number;
  /** Magic defense has no separate display item and is added straight to actual magic defense. */
  magicDefense: number;
  /** Base attack increase, in basis points. */
  attackBonusBps: number;
}

/** Battle effect additions; fixed values use the skill config values directly. */
export interface DragonRuneCombatEffects {
  damageFlat: number;
  incomingFlatReduction: number;
  roundHpRegen: number;
  protectionChanceBps: number;
  singlePhysicalBonusBps: number;
  groupPhysicalBonusBps: number;
  singleMagicBonusBps: number;
  groupMagicBonusBps: number;
  physicalReductionBps: number;
  magicReductionBps: number;
  groupPhysicalReductionBps: number;
  singleMagicReductionBps: number;
  groupReductionBps: number;
  singleReductionBps: number;
  criticalDamageReductionBps: number;
  physicalCriticalDamageBonusBps: number;
  magicCriticalDamageBonusBps: number;
  physicalCriticalChanceBps: number;
  magicCriticalChanceBps: number;
  physicalHitBps: number;
  magicHitBps: number;
  physicalDodgeBps: number;
  magicDodgeBps: number;
  criticalResistanceBps: number;
  sealResistanceBps: number;
  healingReceivedBps: number;
  physicalDefenseIgnoreBps: number;
  waterAbsorbBps: number;
  fireAbsorbBps: number;
  thunderAbsorbBps: number;
  earthAbsorbBps: number;
}

export interface DragonRuneEffects {
  panel: DragonRunePanelBonuses;
  combat: DragonRuneCombatEffects;
  /** Equipped attributes that battle resolution does not support yet; the UI labels them as such. */
  inactive: string[];
}

export function emptyDragonRuneEffects(): DragonRuneEffects {
  return {
    panel: { attack: 0, spirit: 0, speed: 0, mp: 0, defense: 0, hp: 0, magicDefense: 0, attackBonusBps: 0 },
    combat: {
      damageFlat: 0, incomingFlatReduction: 0, roundHpRegen: 0, protectionChanceBps: 0,
      singlePhysicalBonusBps: 0, groupPhysicalBonusBps: 0, singleMagicBonusBps: 0, groupMagicBonusBps: 0,
      physicalReductionBps: 0, magicReductionBps: 0, groupPhysicalReductionBps: 0, singleMagicReductionBps: 0,
      groupReductionBps: 0, singleReductionBps: 0, criticalDamageReductionBps: 0,
      physicalCriticalDamageBonusBps: 0, magicCriticalDamageBonusBps: 0,
      physicalCriticalChanceBps: 0, magicCriticalChanceBps: 0,
      physicalHitBps: 0, magicHitBps: 0, physicalDodgeBps: 0, magicDodgeBps: 0,
      criticalResistanceBps: 0, sealResistanceBps: 0, healingReceivedBps: 0, physicalDefenseIgnoreBps: 0,
      waterAbsorbBps: 0, fireAbsorbBps: 0, thunderAbsorbBps: 0, earthAbsorbBps: 0,
    },
    inactive: [],
  };
}

const PANEL_FIELDS: Partial<Record<number, keyof DragonRunePanelBonuses>> = {
  1: "attack", 101: "spirit", 3: "speed", 4: "mp", 5: "defense", 2: "hp", 107: "magicDefense", 100: "attackBonusBps",
};
const COMBAT_FIELDS: Partial<Record<number, keyof DragonRuneCombatEffects>> = {
  133: "damageFlat", 108: "incomingFlatReduction", 120: "roundHpRegen",
  121: "protectionChanceBps",
  103: "singlePhysicalBonusBps", 104: "groupPhysicalBonusBps", 105: "singleMagicBonusBps", 106: "groupMagicBonusBps",
  110: "physicalReductionBps", 111: "magicReductionBps", 134: "groupPhysicalReductionBps", 113: "singleMagicReductionBps",
  135: "groupReductionBps", 136: "singleReductionBps", 109: "criticalDamageReductionBps",
  127: "physicalCriticalDamageBonusBps", 128: "magicCriticalDamageBonusBps",
  122: "physicalCriticalChanceBps", 123: "magicCriticalChanceBps",
  114: "physicalHitBps", 115: "magicHitBps", 118: "physicalDodgeBps", 117: "magicDodgeBps",
  119: "criticalResistanceBps", 124: "sealResistanceBps", 116: "healingReceivedBps", 126: "physicalDefenseIgnoreBps",
  129: "waterAbsorbBps", 130: "fireAbsorbBps", 131: "thunderAbsorbBps", 132: "earthAbsorbBps",
};

/** Sums the attributes of every equipped dragon rune (including chaos) on one dragon vein. */
export function dragonRuneEffectsOf(runeIds: readonly number[]): DragonRuneEffects {
  const effects = emptyDragonRuneEffects();
  for (const id of runeIds) {
    const rune = dragonRuneDefinition(id);
    if (!rune) continue;
    const percent = attributeIsPercent(rune.attributeType);
    const amount = percent ? Math.round(rune.value * 100) : rune.value;
    const panelField = PANEL_FIELDS[rune.attributeType];
    const combatField = COMBAT_FIELDS[rune.attributeType];
    if (panelField) effects.panel[panelField] += amount;
    else if (combatField) effects.combat[combatField] += amount;
    else effects.inactive.push(dragonRuneAttributeText(rune));
  }
  effects.inactive = [...new Set(effects.inactive)];
  return effects;
}

/** Merges all dragon runes on one dragon vein by attribute and builds the summary text for the UI. */
export function dragonRuneSummary(runeIds: readonly number[]): string[] {
  const totals = new Map<number, number>();
  for (const id of runeIds) {
    const rune = dragonRuneDefinition(id);
    if (rune) totals.set(rune.attributeType, (totals.get(rune.attributeType) ?? 0) + rune.value);
  }
  return [...totals].sort(([left], [right]) => left - right)
    .map(([attributeType, value]) => dragonRuneAttributeText({ attributeType, value: Math.round(value * 10) / 10 }));
}

function attributeIsPercent(type: number): boolean {
  return ATTRIBUTES.get(type)?.percent ?? false;
}
