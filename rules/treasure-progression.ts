import { PlayerError } from "../player-error";
import type { SectRole } from "./sects";
import type { BaseStats, SetLoadout } from "./types";
import { treasures, type Treasure, type TreasureLoadout } from "./treasures";

/** Treasure (fabao) ownership outside battle: stats, loadout, set, essence, power, and upgrade and transfer costs. */

export interface OwnedTreasure {
  rank: number;
  wearer?: string;
  expiresAt?: number;
  readyAt?: number;
  setId?: string;
}

export interface TreasureState {
  owned: Record<number, OwnedTreasure>;
  power: number;
  essence: number;
  quest?: { id: number; won: boolean };
  doll?: { week: string; count: number };
  blessingUntil?: number;
}

export const TREASURE_HOUR_MS = 3600000;
/** Character level that opens treasures. */
export const TREASURE_UNLOCK_LEVEL = 90;
/** Silver for one bag of power dust. */
export const TREASURE_DUST_PRICE = 5000;
/** Power one bag of dust adds, up to the cap. */
export const TREASURE_DUST_POWER = 500;
export const TREASURE_POWER_CAP = 5000;
/** Power granted with the first treasure. */
export const TREASURE_STARTING_POWER = 500;
/** Silver per fragment at the breakthrough ranks. */
export const TREASURE_FRAGMENT_PRICE = 1000;
export const TREASURE_ESSENCE_CAP = 50000;
/** A one-level treasure is temporary and lasts this many hours. */
export const TEMPORARY_TREASURE_HOURS = 720;
export const TREASURE_QUALITY_LABELS = ["", "普通", "优秀", "精良", "精良·突破", "传说", "传说·突破", "史诗"];
/** Upgrade cost by current rank: essence, except ranks 3 and 5, which cost fragments. */
const COMMON_UPGRADE_COSTS = [0, 2000, 4000, 20, 8000, 40, 15000];
const SCHOOL_UPGRADE_COSTS = [0, 3000, 6000, 40, 12000, 60, 22500];
export const TREASURE_ROLE_LABELS: Record<SectRole, string> = { physical: "物理", spell: "法术", control: "封印", support: "辅助" };
/** He Shi Bi and Yu Qing Jing exclude each other. */
const EXCLUSIVE_TREASURES = [2204, 2205];

/** Essence from character experience at the unlock level and above: one per hundred base experience, capped. */
export function earnTreasureEssence(state: TreasureState, baseExperience: number, level: number) {
  if (level >= TREASURE_UNLOCK_LEVEL) state.essence = Math.min(TREASURE_ESSENCE_CAP, state.essence + Math.floor(baseExperience / 100));
}

export function initialTreasures(): TreasureState {
  return { owned: {}, power: 0, essence: 0 };
}

/** An owned treasure that has not expired at `now`. */
export function ownedTreasure(state: TreasureState, id: number, now: number) {
  const item = state.owned[id];
  return item?.expiresAt && item.expiresAt <= now ? undefined : item;
}

/** Active treasures without a sect role work for the whole team without being worn. */
export function automaticTreasure(item: Treasure) {
  return item.kind === "active" && !item.role;
}

export function treasureStats(state: TreasureState, character: string, level: number, now: number): Partial<BaseStats> {
  const stats: Partial<BaseStats> = {};
  if (level < TREASURE_UNLOCK_LEVEL) return stats;
  if (ownedTreasure(state, 3001, now)?.wearer === character) stats.physicalDefense = Math.floor(level / 18 + level * 0.2);
  if (ownedTreasure(state, 3002, now)?.wearer === character) {
    stats.spiritualPower = stats.magicAttack = stats.magicDefense = Math.floor(level / 36 + level * 0.1);
  }
  if (ownedTreasure(state, 3003, now)?.wearer === character) stats.physicalAttack = Math.floor(level / 24 + level * 0.15);
  return stats;
}

/** The wish ring gives its wearer the chosen five-piece set. */
export function treasureSet(state: TreasureState, character: string | undefined, now: number): SetLoadout | undefined {
  const ring = ownedTreasure(state, 3004, now);
  if (character && ring?.wearer === character && ring.setId) return { setId: ring.setId, pieceCount: 5 };
}

export function treasureLoadout(state: TreasureState, character: string | undefined, role: SectRole | undefined, now: number): TreasureLoadout | undefined {
  if (!character) return;
  const ranks: Record<number, number> = {};
  for (const item of treasures) {
    const entry = ownedTreasure(state, item.id, now);
    if (!entry || (item.role && item.role !== role) || (!automaticTreasure(item) && entry.wearer !== character)) continue;
    ranks[item.id] = entry.rank;
  }
  if (Object.keys(ranks).length) return { ranks, power: state.power };
}

/** Grant a treasure at rank 1; returns whether it is temporary. */
export function grantTreasure(state: TreasureState, item: Treasure, now: number) {
  const temporary = item.levels.length === 1;
  if (!Object.keys(state.owned).length) state.power = TREASURE_STARTING_POWER;
  state.owned[item.id] = { rank: 1, ...(temporary ? { expiresAt: now + TEMPORARY_TREASURE_HOURS * TREASURE_HOUR_MS } : {}) };
  return temporary;
}

/** Cost of the next rank; 0 at the top. */
export function treasureUpgradeCost(item: Treasure, rank: number) {
  if (rank >= item.levels.length) return 0;
  return (item.role ? SCHOOL_UPGRADE_COSTS : COMMON_UPGRADE_COSTS)[rank];
}

/** Ranks 3 and 5 are breakthroughs, paid in fragments bought with silver. */
export function treasureUpgradeIsBreakthrough(rank: number) {
  return rank === 3 || rank === 5;
}

/** Essence to swap the ranks of two treasures, by the higher rank. */
export function treasureTransferCost(item: Treasure, rank: number) {
  return item.role ? [0, 600, 900, 1200, 1200, 1500, 1500, 1800][rank] : 1250;
}

/** Power added by one bag of dust; throws at the cap. */
export function treasureDustPower(state: TreasureState): number {
  if (state.power >= TREASURE_POWER_CAP) throw new PlayerError("法宝元力已满。");
  return Math.min(TREASURE_POWER_CAP - state.power, TREASURE_DUST_POWER);
}

/** Two permanent treasures of the same kind (common or sect) with different ranks, neither worn, can swap ranks. */
export function treasureSwapAllowed(item: Treasure, entry: OwnedTreasure, other: Treasure, dest: OwnedTreasure): boolean {
  return !(Boolean(item.role) !== Boolean(other.role) || item.levels.length === 1 || other.levels.length === 1
    || dest.rank === entry.rank || dest.wearer || entry.wearer);
}

/** Wearing rules: two common slots and one sect slot per character, sect treasures need the matching role, and exclusive pairs. */
export function assertTreasureWearable(state: TreasureState, item: Treasure, character: { id: string; role?: SectRole }, now: number): void {
  if (automaticTreasure(item) || item.kind === "utility") throw new PlayerError("请选择需要佩戴的法宝和人物。");
  if (item.role && item.role !== character.role) throw new PlayerError("该法宝需要" + TREASURE_ROLE_LABELS[item.role] + "系人物。");
  const worn = treasures.filter(t => t.id !== item.id && ownedTreasure(state, t.id, now)?.wearer === character.id);
  if (worn.some(t => EXCLUSIVE_TREASURES.includes(t.id)) && EXCLUSIVE_TREASURES.includes(item.id)) throw new PlayerError("和氏璧与玉清镜互斥。");
  if (worn.filter(t => Boolean(t.role) === Boolean(item.role)).length >= (item.role ? 1 : 2)) throw new PlayerError("请先卸下同类法宝。每人有两个常规位、一个系别位。");
}
