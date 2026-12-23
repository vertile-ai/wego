import { drawUniformInt, type Uint32Source } from "./probability";
import type { SectId } from "./sects";
import type { BaseStats } from "./types";
import { PlayerError } from "../player-error";

/**
 * Enhancement talismans: each attribute is made by the enchantment skill of the matching sect, up to five
 * attributes at a time, applied to the weapon for thirty-six hours.
 * The formula follows native FumoBase, and the talisman level is the maker's sect skill level; WEGO removes the
 * per-attribute caps, so the talisman level can reach the sect cap of 160 (after ascension). Entry rage keeps the
 * native 34 + 6 cap.
 */
export const ENCHANTMENT_RULES = {
  physicalAttack: { name: "攻击", coefficient: 1 },
  physicalDefense: { name: "防御", coefficient: 1 },
  maxHp: { name: "气血", coefficient: 2 },
  maxMp: { name: "魔法", coefficient: 7 },
  speed: { name: "速度", coefficient: 0.2 },
  magicAttack: { name: "法攻", coefficient: 2.68 },
  magicDefense: { name: "法防", coefficient: 2.68 },
  entryRage: { name: "入场愤怒", coefficient: 4 },
} as const;

export type EnchantmentAttribute = keyof typeof ENCHANTMENT_RULES;
export const ENCHANTMENT_ATTRIBUTES = Object.keys(ENCHANTMENT_RULES) as EnchantmentAttribute[];
/** Maximum number of attributes chosen per talisman. */
export const ENCHANTMENT_ATTRIBUTE_COUNT = 5;

/** The eight sect enchantment skills in native PERFORM_DATA: each attribute is made by exactly one sect. */
export const SECT_ENCHANTMENTS: Record<EnchantmentAttribute, { sectId: SectId; skillName: string }> = {
  physicalAttack: { sectId: "donghai_longgong", skillName: "龙威" },
  physicalDefense: { sectId: "pansi_ling", skillName: "丝舞阵" },
  maxHp: { sectId: "mowang_shan", skillName: "魔王附化" },
  maxMp: { sectId: "tianmo_li", skillName: "莲华奥术" },
  speed: { sectId: "qixing_fangcun", skillName: "神行符" },
  magicAttack: { sectId: "nanhai_putuo", skillName: "莲心御灵" },
  magicDefense: { sectId: "lingxiao_tiangong", skillName: "天威护法" },
  entryRage: { sectId: "zhenyuan_wuzhuang", skillName: "混元之气" },
};
/** min_sklv of the native enchantment skills: requires sect skill level 35. */
export const SECT_ENCHANTMENT_MIN_SKILL_LEVEL = 35;

/** Native enchantment vitality cost `sklv/2`: charged once per attribute at the sect skill level that makes it. */
export function enchantmentVitalityCost(skillLevel: number): number {
  return Math.floor(skillLevel / 2);
}
export const MAX_ENCHANTMENT_LEVEL = 160;
export const ENCHANTMENT_DURATION_MS = 36 * 60 * 60 * 1000;

export interface TemporaryWeaponEnchantment {
  /** Sect skill level actually used for each attribute. */
  levels: Partial<Record<EnchantmentAttribute, number>>;
  /** The five raw values actually rolled when making the talisman. */
  values: Partial<Record<EnchantmentAttribute, number>>;
  expiresAtMs: number;
}

/** Per-attribute cap at this talisman level; the floor is half the cap, rounded down. */
export function enchantmentMaximum(attribute: EnchantmentAttribute, skillLevel: number): number {
  const rule = ENCHANTMENT_RULES[attribute];
  if (!rule || !Number.isInteger(skillLevel) || skillLevel < 1 || skillLevel > MAX_ENCHANTMENT_LEVEL) {
    throw new Error("附魔属性或技能等级无效。");
  }
  if (attribute === "entryRage") {
    return Math.trunc(Math.min(34, (skillLevel + 16) / rule.coefficient)
      + Math.min(6, Math.max(0, (skillLevel - 110) / 4)));
  }
  const base = attribute === "magicAttack" || attribute === "magicDefense"
    ? skillLevel / rule.coefficient + 1
    : (skillLevel * 1.15 + 1) * rule.coefficient;
  return Math.trunc(base);
}

export function enchantmentRange(attribute: EnchantmentAttribute, skillLevel: number): { min: number; max: number } {
  const max = enchantmentMaximum(attribute, skillLevel);
  return { min: Math.trunc(max / 2), max };
}

function assertAttributes(attributes: readonly string[]): asserts attributes is EnchantmentAttribute[] {
  if (attributes.length < 1 || attributes.length > ENCHANTMENT_ATTRIBUTE_COUNT || new Set(attributes).size !== attributes.length
    || attributes.some((attribute) => !(attribute in ENCHANTMENT_RULES))) {
    throw new PlayerError(`强化符一次选一到${ENCHANTMENT_ATTRIBUTE_COUNT}种属性，不能重复。`);
  }
}

/** Makes one talisman: each attribute rolls uniformly between floor and cap at its own sect skill level. */
export function rollWeaponEnchantment(levels: Partial<Record<EnchantmentAttribute, number>>, source: Uint32Source, nowMs: number): TemporaryWeaponEnchantment {
  const attributes = Object.keys(levels);
  assertAttributes(attributes);
  const values: Partial<Record<EnchantmentAttribute, number>> = {};
  for (const attribute of attributes) {
    const { min, max } = enchantmentRange(attribute, levels[attribute]!);
    values[attribute] = min + drawUniformInt(source, max - min + 1);
  }
  return { levels: { ...levels }, values, expiresAtMs: nowMs + ENCHANTMENT_DURATION_MS };
}

/** For test lineups: a max-value talisman at server level plus fifteen, up to level 140. */
export function maxWeaponEnchantment(serverLevel: number, attributes: EnchantmentAttribute[], nowMs: number): TemporaryWeaponEnchantment {
  if (!Number.isInteger(serverLevel) || serverLevel < 1) throw new Error("服务器等级无效。");
  assertAttributes(attributes);
  const skillLevel = Math.min(serverLevel + 15, 140);
  const values = Object.fromEntries(attributes.map((attribute) => [attribute, enchantmentMaximum(attribute, skillLevel)]));
  const levels = Object.fromEntries(attributes.map((attribute) => [attribute, skillLevel]));
  return { levels, values, expiresAtMs: nowMs + ENCHANTMENT_DURATION_MS };
}

/** After expiry it no longer enters new panels or new battles; battles already entered use the locked snapshot. */
export function weaponEnchantmentContribution(enchantment: TemporaryWeaponEnchantment | undefined, nowMs: number): { stats: Partial<BaseStats>; entryRage: number } {
  const stats: Partial<BaseStats> = {};
  let entryRage = 0;
  if (!enchantment?.values || enchantment.expiresAtMs <= nowMs) return { stats, entryRage };
  for (const [attribute, amount] of Object.entries(enchantment.values) as Array<[EnchantmentAttribute, number]>) {
    if (attribute === "entryRage") entryRage = amount;
    else stats[attribute] = amount;
  }
  return { stats, entryRage };
}
