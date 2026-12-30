import { expect, test } from "vitest";
import { createTradeMarket, TRADE_HOUR_MS, TRADE_STEP_MS } from "wego-engine/rules/economy/trade-market";
import { buyGood, sellGood } from "wego-engine/rules/economy/trade";
import { createRewardPools, floatTier, rollJackpot } from "wego-engine/rules/economy/reward-pools";
import { drawWeighted } from "wego-engine/rules/economy/draws";
import { redeem } from "wego-engine/rules/economy/points";
import { addInventoryItem, BISHUI_PEARL_ITEM_ID, defineInventoryItem, getInventoryItem, TELEPORT_STONE_ITEM_ID } from "wego-engine/rules/inventory";

test("bag uniqueness and warehouse eligibility are independent item settings", () => {
  const item = getInventoryItem(TELEPORT_STONE_ITEM_ID);
  expect(defineInventoryItem({ ...item, canStoreInWarehouse: true }))
    .toMatchObject({ uniqueInBag: true, canStoreInWarehouse: true });
  expect(defineInventoryItem({ ...item, uniqueInBag: false }))
    .toMatchObject({ uniqueInBag: false, canStoreInWarehouse: false });
});

test("multiple grants of permanent travel items leave one of each in the bag", () => {
  let bag = addInventoryItem({ slots: [] }, TELEPORT_STONE_ITEM_ID, 3);
  bag = addInventoryItem(bag, BISHUI_PEARL_ITEM_ID, 3);
  bag = addInventoryItem(bag, TELEPORT_STONE_ITEM_ID);
  bag = addInventoryItem(bag, BISHUI_PEARL_ITEM_ID);
  expect(bag.slots).toEqual([
    { itemId: TELEPORT_STONE_ITEM_ID, quantity: 1 },
    { itemId: BISHUI_PEARL_ITEM_ID, quantity: 1 },
  ]);
});

function sequence(values: number[]) {
  let index = 0;
  return () => values[index++ % values.length]!;
}

test("a market used on its own: buying raises the price, selling lowers it, and the premium decays", () => {
  let now = 10 * TRADE_HOUR_MS;
  const market = createTradeMarket(undefined, () => now);
  const apple = { itemId: "apple", buyPrice: 1_000 };
  let silver = 100_000;
  const bag = new Map<string, number>();
  const wallet = { silver: () => silver, spendSilver: (n: number) => { silver -= n; }, grantSilver: (n: number) => { silver += n; } };
  const items = {
    assertRoom: () => {},
    addItem: (id: string, n = 1) => { bag.set(id, (bag.get(id) ?? 0) + n); },
    consumeAt: () => { bag.set("apple", bag.get("apple")! - 1); },
  };

  const bought = buyGood(market, apple, 10, wallet, items);
  expect(bought.total).toBe(10_025); // 1000, 1001 (1000.5 rounds up), 1001, 1002, 1002, ... 1005
  expect(silver).toBe(100_000 - bought.total);
  expect(bag.get("apple")).toBe(10);
  expect(market.prices("apple", 1_000).marketPrice).toBe(1_005);

  now += 6 * TRADE_STEP_MS;
  expect(market.prices("apple", 1_000).premium).toBeLessThan(5);

  const sold = sellGood(market, apple, 0, 4, wallet, items);
  expect(sold.total).toBeGreaterThan(0);
  expect(bag.get("apple")).toBe(6);
  expect(market.prices("apple", 1_000).premium).toBe(sold.endPremium);
  expect(sold.endPremium).toBeLessThan(sold.startPrice - 1_000);

  const restored = createTradeMarket(market.exportState(), () => now);
  expect(restored.prices("apple", 1_000)).toEqual(market.prices("apple", 1_000));
});

test("reward pools used on their own: tiers by value, grouped slots and a floated tier", () => {
  const entries = [
    { name: "pebble", value: 10 },
    { name: "red card", value: 30, group: "cards" },
    { name: "blue card", value: 40, group: "cards" },
    { name: "crown", value: 900 },
  ];
  const pools = createRewardPools({
    tiers: [1, 2] as const,
    ranges: { 1: { min: 0, max: 50 }, 2: { min: 50, max: 1_000 } },
    entries,
    fill: { 2: { name: "coins", value: 500 } },
  });
  expect(pools.pool(1).map(entry => entry.name)).toEqual(["pebble", "red card", "blue card"]);
  expect(pools.pool(2).map(entry => entry.name)).toEqual(["crown", "coins"]);
  // Two slots in tier 1: the pebble and the card group. 0.6 picks the group, then 0.9 the second card.
  expect(pools.draw(1, sequence([0.6, 0.9])).name).toBe("blue card");
  expect(pools.draw(1, sequence([0.1])).name).toBe("pebble");

  const floats = [{ step: -1, weight: 0.2 }, { step: 0, weight: 0.5 }, { step: 1, weight: 0.3 }];
  expect(floatTier<number>(1, () => 0.1, floats, 2)).toBe(1); // never below tier 1
  expect(floatTier<number>(1, () => 0.95, floats, 2)).toBe(2);
  expect(floatTier<number>(2, () => 0.95, floats, 2)).toBe(2); // capped

  expect(rollJackpot(() => 0.04, [{ chance: 0.05, win: () => "jackpot" }])).toBe("jackpot");
  expect(rollJackpot(() => 0.06, [{ chance: 0.05, win: () => "jackpot" }])).toBeUndefined();
  expect(drawWeighted([{ weight: 1, id: "a" }, { weight: 3, id: "b" }], () => 0.3).id).toBe("b");
});

test("the market stops at its hourly limits, and a premium loses a tenth in six hours", () => {
  let now = 10 * TRADE_HOUR_MS;
  const market = createTradeMarket(undefined, () => now);
  // 400 purchases of +0.5 reach the limit of +200; the next one pays 1200 x 1.4.
  const toLimit = market.quote("apple", 1_000, "buy", 400);
  expect(toLimit).toMatchObject({ total: 440_000, endPremium: 200 });
  expect(market.quote("apple", 1_000, "buy", 401)).toMatchObject({ total: 441_680, endPremium: 200 });
  market.commit(toLimit);
  expect(market.prices("apple", 1_000)).toMatchObject({ limitUp: true, buyPrice: 1_680, sellPrice: 1_140 });

  // 200 sales of -0.5 reach the limit of -100; the next one gets 900 x 0.8.
  const drop = market.quote("pear", 1_000, "sell", 200);
  expect(market.quote("pear", 1_000, "sell", 201).total - drop.total).toBe(720);

  market.commit(market.quote("plum", 1_000, "buy", 100));
  now += 6 * TRADE_HOUR_MS;
  expect(market.prices("plum", 1_000).premium).toBeCloseTo(45);
});

test("buying and selling straight back always loses silver", () => {
  for (const quantity of [1, 10, 400, 999]) {
    const market = createTradeMarket(undefined, () => 10 * TRADE_HOUR_MS);
    const bought = market.quote("apple", 1_000, "buy", quantity);
    market.commit(bought);
    expect(market.quote("apple", 1_000, "sell", quantity).total).toBeLessThan(bought.total);
  }
});

test("a full bag or a stale quote costs nothing and leaves the market alone", () => {
  const market = createTradeMarket(undefined, () => 10 * TRADE_HOUR_MS);
  const apple = { itemId: "apple", buyPrice: 1_000 };
  let spent = 0;
  const wallet = { spendSilver: (amount: number) => { spent += amount; } };
  const full = { assertRoom: () => { throw new Error("full"); }, addItem: () => {} };
  expect(() => buyGood(market, apple, 1, wallet, full)).toThrow("full");
  expect(() => buyGood(market, apple, 1, wallet, { ...full, assertRoom: () => {} }, { expectedTotal: 999 })).toThrow();
  expect(() => redeem(full, "apple", 1, () => { spent += 1; })).toThrow("full");
  expect([spent, market.prices("apple", 1_000).premium]).toEqual([0, 0]);
});
