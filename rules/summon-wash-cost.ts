/**
 * Summon washing rules: costs the wash pill currency (`WASH_PILL_NAME`); the amount depends on battle level.
 *
 * The normal wash cost is a curve: each ten levels adds 1, 1, 2, 3, 4, 5, 6 more than the previous step,
 * then a fixed 6, extended up to level 155 (no level-155 summons are released yet). A variant wash costs double the normal one.
 * Level 65: 17 / 34, level 95: 35 / 70, level 105: 41 / 82.
 */
export const WASH_PILL_NAME = "宠物洗练丹";

/**
 * Buying wash pills: base price 100 taels, using the trading center's server-wide market price (the more bought, the higher
 * the price, falling back over time). Pills can only be bought, never sold back, and do not appear in the sellable catalog.
 * Daily activities may also grant them directly.
 */
export const WASH_PILL_PRICE = 100;
/** Market item id; the wash pill is an account material, not a bag item. */
export const WASH_PILL_MARKET_ID = "summon_wash_pill";
/** At most 20 per purchase; buying more takes several purchases at the raised price. */
export const WASH_PILL_PURCHASE_LIMIT = 20;

/** Fixed chance of washing a variant, in basis points (2.5%). */
export const WASH_VARIANT_CHANCE_BPS = 250;

/**
 * After this many consecutive washes without a variant, the next wash is guaranteed to be a variant; counted per summon.
 * Washing a summon that is already a variant keeps it a variant; when it rolls every skill of its species, there is an
 * extra chance of one more variant skill.
 */
export const WASH_VARIANT_PITY_LIMIT = 50;

/** Normal wash cost by battle level. */
const NORMAL_COST_BY_LEVEL: Record<number, number> = {
  5: 1, 15: 2, 25: 3, 35: 5, 45: 8, 55: 12, 65: 17, 75: 23, 85: 29, 95: 35, 105: 41,
  115: 47, 125: 53, 135: 59, 145: 65, 155: 71,
};

/** Whether this battle level has a wash cost; summons without one (such as battle level 0) cannot be washed. */
export function hasWashPillCost(battleLevel: number): boolean {
  return NORMAL_COST_BY_LEVEL[battleLevel] !== undefined;
}

/** Wash pills spent on one wash; `isVariant` means the summon being washed is currently a variant. */
export function washPillCost(battleLevel: number, isVariant: boolean): number {
  const normal = NORMAL_COST_BY_LEVEL[battleLevel];
  if (normal === undefined) throw new Error(`没有参战等级 ${battleLevel} 的洗炼费用。`);
  return isVariant ? normal * 2 : normal;
}
