import { PlayerError } from "../../player-error";

/**
 * A server-wide market where every trade moves the price. A purchase raises an item's premium over its base price and a
 * sale lowers it; the premium decays back toward zero every five minutes. Limit up and limit down are measured against
 * the average price of the previous hour. Once an item is at a limit, further trades are charged the limit price with a
 * surcharge (buy) or a discount (sell) and no longer move the price. All rates are WEGO settings.
 */
export const TRADE_STEP_MS = 5 * 60_000;
export const TRADE_HOUR_MS = 60 * 60_000;
export const TRADE_UNIT_RATE = 0.0005;
export const TRADE_BUYBACK_RATE = 0.95;
export const TRADE_DECAY_FACTOR = Math.pow(0.9, 1 / 72);
export const MAX_TRADE_QUANTITY = 999;
export const TRADE_LIMIT_UP_RATE = 0.2;
export const TRADE_LIMIT_DOWN_RATE = 0.1;
export const TRADE_LIMIT_UP_SURCHARGE = 1.4;
export const TRADE_LIMIT_DOWN_DISCOUNT = 0.8;

interface ItemMarket {
  premium: number;
  observedAt: number;
  hourStart: number;
  hourArea: number;
  referencePrice: number;
}
export interface TradeMarketState {
  revision: number;
  goods: Record<string, ItemMarket>;
}
export interface TradeQuote {
  itemId: string;
  side: "buy" | "sell";
  quantity: number;
  total: number;
  startPrice: number;
  endPrice: number;
  endPremium: number;
}

export function assertMarketQuantity(quantity: unknown): number {
  if (!Number.isSafeInteger(quantity) || (quantity as number) < 1 || (quantity as number) > MAX_TRADE_QUANTITY) {
    throw new PlayerError(`每笔交易数量必须是1至${MAX_TRADE_QUANTITY}的整数。`);
  }
  return quantity as number;
}

/**
 * One shared market. A trade changes the premium at once; the five-minute boundaries only apply the natural decay.
 * `clock` returns the current time in milliseconds. The caller persists `captureState()` whenever it returns a state.
 */
export function createTradeMarket(saved: TradeMarketState | undefined, clock: () => number) {
  const state: TradeMarketState = saved ? structuredClone(saved) : { revision: 0, goods: {} };
  let capturedRevision = state.revision;
  function item(itemId: string, basePrice: number): ItemMarket {
    const now = clock();
    let entry = state.goods[itemId];
    if (!entry) {
      const hourStart = Math.floor(now / TRADE_HOUR_MS) * TRADE_HOUR_MS;
      entry = state.goods[itemId] = { premium: 0, observedAt: now, hourStart,
        hourArea: basePrice * (now - hourStart), referencePrice: basePrice };
      state.revision++;
    }
    while (entry.observedAt < now) {
      const nextStep = (Math.floor(entry.observedAt / TRADE_STEP_MS) + 1) * TRADE_STEP_MS;
      const nextHour = entry.hourStart + TRADE_HOUR_MS;
      const next = Math.min(now, nextStep, nextHour);
      entry.hourArea += Math.round(basePrice + entry.premium) * (next - entry.observedAt);
      entry.observedAt = next;
      if (next === nextStep) entry.premium *= TRADE_DECAY_FACTOR;
      if (next === nextHour) {
        entry.referencePrice = entry.hourArea / TRADE_HOUR_MS;
        entry.hourStart = nextHour;
        entry.hourArea = 0;
      }
      state.revision++;
    }
    return entry;
  }
  /** The range the premium may move in: the sell price stays between 0.9 and 1.2 times the previous hour's average. */
  function band(entry: ItemMarket, basePrice: number) {
    return { cap: entry.referencePrice * (1 + TRADE_LIMIT_UP_RATE) - basePrice,
      floor: entry.referencePrice * (1 - TRADE_LIMIT_DOWN_RATE) - basePrice };
  }
  function unitPrice(basePrice: number, premium: number, side: "buy" | "sell", limits: { cap: number; floor: number }) {
    const market = Math.round(basePrice + premium);
    if (side === "buy") return premium >= limits.cap ? Math.round(market * TRADE_LIMIT_UP_SURCHARGE) : market;
    return premium <= limits.floor ? Math.floor(market * TRADE_LIMIT_DOWN_DISCOUNT) : Math.floor(market * TRADE_BUYBACK_RATE);
  }
  function prices(itemId: string, basePrice: number) {
    const entry = item(itemId, basePrice);
    const limits = band(entry, basePrice);
    const marketPrice = Math.round(basePrice + entry.premium);
    const limitUp = entry.premium >= limits.cap, limitDown = entry.premium <= limits.floor;
    const changePercent = (marketPrice / entry.referencePrice - 1) * 100;
    return { buyPrice: unitPrice(basePrice, entry.premium, "buy", limits), sellPrice: unitPrice(basePrice, entry.premium, "sell", limits),
      marketPrice, basePrice, rawPrice: basePrice + entry.premium, premium: entry.premium, priceStep: basePrice * TRADE_UNIT_RATE,
      referencePrice: entry.referencePrice, changePercent, limitUp, limitDown,
      limitUpPrice: basePrice + limits.cap, limitDownPrice: basePrice + limits.floor,
      changeText: limitUp ? "涨停" : limitDown ? "跌停"
        : Math.abs(changePercent) < 0.005 ? "0.00%" : `${changePercent > 0 ? "+" : ""}${changePercent.toFixed(2)}%` };
  }
  function quote(itemId: string, basePrice: number, side: "buy" | "sell", quantity: unknown): TradeQuote {
    const amount = assertMarketQuantity(quantity);
    const entry = item(itemId, basePrice);
    const limits = band(entry, basePrice);
    let premium = entry.premium;
    const startPrice = Math.round(basePrice + premium);
    const step = basePrice * TRADE_UNIT_RATE;
    let total = 0;
    for (let index = 0; index < amount; index++) {
      total += unitPrice(basePrice, premium, side, limits);
      if (side === "buy" && premium < limits.cap) premium = Math.min(limits.cap, premium + step);
      if (side === "sell" && premium > limits.floor) premium = Math.max(limits.floor, premium - step);
    }
    if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(Math.round(basePrice + premium))) {
      throw new Error("交易金额超出安全整数范围。");
    }
    return { itemId, side, quantity: amount, total, startPrice, endPrice: Math.round(basePrice + premium), endPremium: premium };
  }
  function commit(quote: TradeQuote) {
    state.goods[quote.itemId].premium = quote.endPremium;
    state.revision++;
  }
  function captureState(): TradeMarketState | undefined {
    if (capturedRevision === state.revision) return undefined;
    capturedRevision = state.revision;
    return structuredClone(state);
  }
  return { prices, quote, commit, captureState, exportState: (): TradeMarketState => structuredClone(state),
    timing: () => ({ serverTime: clock(), nextSettlementAt: (Math.floor(clock() / TRADE_STEP_MS) + 1) * TRADE_STEP_MS,
      nextReferenceAt: (Math.floor(clock() / TRADE_HOUR_MS) + 1) * TRADE_HOUR_MS }) };
}
export type TradeMarket = ReturnType<typeof createTradeMarket>;
