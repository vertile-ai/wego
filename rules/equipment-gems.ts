import type { EquipmentSlot } from "./build";
import type { BaseStats } from "./types";
import { PlayerError } from "../player-error";

/** Ten gem kinds for hero equipment; each piece holds at most two legal gem kinds. */
export type GemKind = "sun" | "moon" | "ruby" | "black" | "relic" | "mystery"
  | "blue" | "red" | "yellow" | "green";

export interface EquipmentGem {
  kind: GemKind;
  /** Installed rank from 1; ranks on an item must be consecutive. */
  rank: number;
}

/** Level-1 gems inlaid in the current rank; once gemRankCost gems are in, the rank completes and this resets. */
export interface EquipmentGemProgress {
  kind: GemKind;
  count: number;
}

export interface GemDefinition {
  kind: GemKind;
  label: string;
  stat: keyof BaseStats;
  /** Stat value contributed by each installed rank. */
  value: number;
  /** The native mystery stone adds equipment level x 1 per rank; value is unused in that case. */
  valuePerItemLevel?: true;
  slots: readonly EquipmentSlot[];
}

export const SOCKET_CRAFT_EXTRA_RANKS = 2;
const GEM_GROWTH_BPS = 2_000;

export const gemDefinitions: readonly GemDefinition[] = [
  { kind: "sun", label: "太阳石", stat: "physicalAttack", value: 8, slots: ["weapon", "headwear"] },
  { kind: "moon", label: "月亮石", stat: "physicalDefense", value: 12, slots: ["headwear", "armor"] },
  { kind: "ruby", label: "红玛瑙", stat: "maxHp", value: 40, slots: ["armor", "belt"] },
  { kind: "black", label: "黑宝石", stat: "speed", value: 8, slots: ["belt", "boots"] },
  { kind: "relic", label: "舍利子", stat: "spiritualPower", value: 6, slots: ["armor", "necklace"] },
  { kind: "mystery", label: "神秘石", stat: "maxMp", value: 0, valuePerItemLevel: true, slots: ["headwear", "belt", "weapon"] },
  { kind: "blue", label: "蓝宝石", stat: "waterAbsorbChanceBps", value: 200, slots: ["necklace", "boots"] },
  { kind: "red", label: "红宝石", stat: "fireAbsorbChanceBps", value: 200, slots: ["necklace", "boots"] },
  { kind: "yellow", label: "黄宝石", stat: "thunderAbsorbChanceBps", value: 200, slots: ["necklace", "boots"] },
  { kind: "green", label: "绿宝石", stat: "earthAbsorbChanceBps", value: 200, slots: ["necklace", "boots"] },
];

const gemByKind = new Map(gemDefinitions.map((definition) => [definition.kind, definition]));

/** Normal cap is one rank at level 0, one more per ten levels, up to twelve ranks; Jiangxin adds two more ranks, and level-less equipment has no cap. */
export const MAX_GEM_RANK = 12;

export function gemCap(requiredLevel: number, passiveIds: readonly string[] = []): number {
  if (!Number.isInteger(requiredLevel) || requiredLevel < 0) {
    throw new Error("装备需求等级必须是非负整数。");
  }
  if (passiveIds.includes("no_level")) return Number.POSITIVE_INFINITY;
  return Math.min(MAX_GEM_RANK, Math.floor(requiredLevel / 10) + 1)
    + (passiveIds.includes("socket_craft") ? SOCKET_CRAFT_EXTRA_RANKS : 0);
}

/** Level-1 gems needed for ranks one to twelve (WEGO setting). */
const GEM_RANK_COSTS = [1, 2, 4, 6, 8, 16, 32, 48, 56, 64, 72, 81] as const;

/** Level-1 gems needed for rank `rank`: table lookup up to rank twelve, then each rank doubles the previous one (162, 324, ...). */
export function gemRankCost(rank: number): number {
  return rank <= MAX_GEM_RANK ? GEM_RANK_COSTS[rank - 1]! : GEM_RANK_COSTS[MAX_GEM_RANK - 1] * 2 ** (rank - MAX_GEM_RANK);
}

/**
 * Inlays level-1 gems one by one: fill the current rank, complete it when full, continue with the next, until quantity runs out or the cap is reached.
 * Returns the new rank and progress, and the number of gems actually consumed.
 */
export function inlayLevelOneGems(
  item: { slot: EquipmentSlot; requiredLevel: number; passiveIds?: readonly string[];
    gems?: readonly EquipmentGem[]; gemProgress?: EquipmentGemProgress },
  kind: GemKind,
  quantity: number,
): { gems: EquipmentGem[]; gemProgress?: EquipmentGemProgress; spent: number } {
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error("镶嵌数量必须是正整数。");
  const definition = gemDefinition(kind);
  if (!definition.slots.includes(item.slot)) throw new PlayerError(`${definition.label}不能镶在这个部位。`);
  const gems = [...(item.gems ?? [])];
  const progress = item.gemProgress;
  if (progress !== undefined && progress.kind !== kind) {
    throw new PlayerError(`当前段正在镶嵌${gemDefinition(progress.kind).label}，镶满后才能换宝石。`);
  }
  const kinds = new Set(gems.map((gem) => gem.kind));
  if (!kinds.has(kind) && kinds.size >= 2) throw new PlayerError("一件装备最多镶嵌两种宝石。");
  const cap = gemCap(item.requiredLevel, item.passiveIds);
  if (gems.length >= cap) throw new PlayerError(`这件装备最多镶嵌 ${cap} 段宝石。`);
  let count = progress?.count ?? 0;
  let spent = 0;
  while (spent < quantity && gems.length < cap) {
    const take = Math.min(gemRankCost(gems.length + 1) - count, quantity - spent);
    count += take;
    spent += take;
    if (count === gemRankCost(gems.length + 1)) {
      gems.push({ kind, rank: gems.length + 1 });
      count = 0;
    }
  }
  return { gems, ...(count > 0 ? { gemProgress: { kind, count } } : {}), spent };
}

export function gemDefinition(kind: GemKind): GemDefinition {
  const definition = gemByKind.get(kind);
  if (definition === undefined) {
    throw new Error(`未知的装备宝石 ${String(kind)}。`);
  }
  return definition;
}

export function gemItemId(kind: GemKind, rank: number): string {
  gemDefinition(kind);
  if (!Number.isInteger(rank) || rank < 1 || rank > MAX_GEM_RANK) {
    throw new Error(`装备宝石等级必须是 1 到 ${MAX_GEM_RANK} 之间的整数。`);
  }
  return `gem_${kind}_${rank}`;
}

/** Bonus multiplier of rank `rank`: one times per rank up to twelve, two times at rank thirteen, three at fourteen, and one more per rank after that. */
export function gemRankMultiplier(rank: number): number {
  return Math.max(1, rank - MAX_GEM_RANK + 1);
}

/** Bonus of rank `rank`: mystery stone by equipment level, others a fixed value, then multiplied by that rank's multiplier. */
export function gemRankValue(definition: GemDefinition, requiredLevel: number, rank: number): number {
  return (definition.valuePerItemLevel ? requiredLevel : definition.value) * gemRankMultiplier(rank);
}

/** Return panel modifiers; every installed rank contributes its own rank value once. */
export function equipmentGemModifiers(
  gems: readonly EquipmentGem[] | undefined,
  requiredLevel: number,
  passiveIds: readonly string[] = [],
): Array<Partial<BaseStats>> {
  if (gems === undefined || gems.length === 0) return [];
  const baseContribution: Partial<BaseStats> = {};
  for (const gem of gems) {
    const definition = gemDefinition(gem.kind);
    baseContribution[definition.stat] = (baseContribution[definition.stat] ?? 0) + gemRankValue(definition, requiredLevel, gem.rank);
  }

  const hasGemGrowth = passiveIds.includes("gem_growth");
  const adjustedContribution: Partial<BaseStats> = {};
  for (const [stat, rawValue] of Object.entries(baseContribution) as Array<[keyof BaseStats, number | undefined]>) {
    if (rawValue === undefined) continue;
    // Black gem speed resolves at a fixed 8 per forge level, unaffected by easy growth.
    let value = rawValue;
    if (stat !== "speed" && hasGemGrowth) {
      value = Math.floor(value * (10_000 + GEM_GROWTH_BPS) / 10_000);
    }
    adjustedContribution[stat] = value;
  }
  return [adjustedContribution];
}

export function validateEquipmentGems(
  gems: readonly EquipmentGem[] | undefined,
  slot: EquipmentSlot,
  requiredLevel: number,
  equipmentId: string,
  passiveIds: readonly string[] = [],
): void {
  if (gems === undefined || gems.length === 0) return;
  const cap = gemCap(requiredLevel, passiveIds);
  if (gems.length > cap) {
    throw new Error(`装备 ${equipmentId} 最多只能镶嵌 ${cap} 级宝石。`);
  }
  const kinds = new Set<GemKind>();
  for (const [index, gem] of gems.entries()) {
    const definition = gemDefinition(gem.kind);
    if (!definition.slots.includes(slot)) {
      throw new Error(`宝石 ${gem.kind} 不能镶嵌在 ${slot} 部位。`);
    }
    if (gem.rank !== index + 1) {
      throw new Error(`装备 ${equipmentId} 的宝石等级必须从 1 级起连续。`);
    }
    kinds.add(gem.kind);
  }
  if (kinds.size > 2) {
    throw new Error(`装备 ${equipmentId} 最多只能镶嵌两种宝石。`);
  }
}
