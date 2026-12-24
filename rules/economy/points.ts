/** Point balances that activities award and shops spend. The game supplies the pools, awards and prices. */

/**
 * Adds an award to the balances, pool by pool in `pools` order. Amounts are floored; zero and negative amounts are
 * skipped. Returns what was added and the new balance of each pool that changed.
 */
export function awardPoints<Pool extends string>(
  points: Record<Pool, number>,
  pools: readonly Pool[],
  award: Partial<Record<Pool, number>>,
): { pool: Pool; amount: number; total: number }[] {
  const gained: { pool: Pool; amount: number; total: number }[] = [];
  for (const pool of pools) {
    const amount = Math.max(0, Math.floor(award[pool] ?? 0));
    if (amount === 0) continue;
    points[pool] += amount;
    gained.push({ pool, amount, total: points[pool] });
  }
  return gained;
}

/**
 * An exchange: checks the bag has room for the reward, then takes the payment (points, tokens or anything else the
 * caller's `pay` takes), then adds the reward. Nothing is paid when the bag is full.
 */
export function redeem(
  bag: { assertRoom(itemId: string, quantity: number): unknown; addItem(itemId: string, quantity?: number): unknown },
  itemId: string,
  quantity: number,
  pay: () => void,
): void {
  bag.assertRoom(itemId, quantity);
  pay();
  bag.addItem(itemId, quantity);
}
