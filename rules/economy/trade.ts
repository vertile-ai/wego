import { PlayerError } from "../../player-error";
import { assertMarketQuantity, type TradeMarket, type TradeQuote } from "./trade-market";

/**
 * Buying from and selling to the market. The game supplies its goods catalogue (an item ID and a base price per good)
 * and the account it trades with through the two small interfaces below.
 */
export interface TradeGoodPrice {
  itemId: string;
  /** Base price the market floats around. */
  buyPrice: number;
}

export interface TradeWallet {
  silver(): number;
  spendSilver(amount: number): unknown;
  grantSilver(amount: number): unknown;
}

export interface TradeBag<Quality = number> {
  assertRoom(itemId: string, quantity: number, quality?: Quality): unknown;
  addItem(itemId: string, quantity?: number, quality?: Quality): unknown;
  countItem(itemId: string): number;
  consumeItem(itemId: string, quantity?: number): unknown;
  consumeAt(slotIndex: number): unknown;
}

/** Rejects a trade whose price moved after the player saw the quote. */
export function assertExpectedTotal(expected: unknown, actual: number): void {
  if (expected !== undefined && (!Number.isSafeInteger(expected) || expected !== actual)) {
    throw new PlayerError("行情已变化，请刷新报价后重新交易。");
  }
}

export function assertSafeTotal(price: number, quantity: number): number {
  const total = price * quantity;
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error("交易金额超出安全整数范围。");
  return total;
}

/** Quote for a good from the caller's catalogue; `good` is undefined when the item is not in it. */
export function quoteGood(market: TradeMarket, good: TradeGoodPrice | undefined, side: unknown, quantity: unknown): TradeQuote {
  if (!good) throw new Error("商品不在商会目录中。");
  if (side !== "buy" && side !== "sell") throw new Error("请选择购买或出售报价。");
  return market.quote(good.itemId, good.buyPrice, side, quantity);
}

/**
 * Buys `quantity` of a good at the market price: checks the quantity and an optional per-trade limit, checks the
 * expected total and bag room, then takes the silver, adds the items and moves the market.
 */
export function buyGood<Quality>(
  market: TradeMarket,
  good: TradeGoodPrice,
  quantity: unknown,
  wallet: Pick<TradeWallet, "spendSilver">,
  bag: Pick<TradeBag<Quality>, "assertRoom" | "addItem">,
  options: { expectedTotal?: unknown; limit?: { max: number; message: string }; quality?: Quality } = {},
): TradeQuote {
  const amount = assertMarketQuantity(quantity);
  if (options.limit && amount > options.limit.max) throw new PlayerError(options.limit.message);
  const quote = market.quote(good.itemId, good.buyPrice, "buy", amount);
  assertExpectedTotal(options.expectedTotal, quote.total);
  bag.assertRoom(good.itemId, amount, options.quality);
  wallet.spendSilver(quote.total);
  bag.addItem(good.itemId, amount, options.quality);
  market.commit(quote);
  return quote;
}

/**
 * Sells `amount` items from one bag slot at the market price. The caller has already checked the slot holds a sellable
 * good and at least `amount` of it.
 */
export function sellGood(
  market: TradeMarket,
  good: TradeGoodPrice,
  slotIndex: number,
  amount: number,
  wallet: Pick<TradeWallet, "silver" | "grantSilver">,
  bag: Pick<TradeBag, "consumeAt">,
  expectedTotal?: unknown,
): TradeQuote {
  const quote = market.quote(good.itemId, good.buyPrice, "sell", amount);
  assertExpectedTotal(expectedTotal, quote.total);
  if (!Number.isSafeInteger(wallet.silver() + quote.total)) throw new Error("银两余额超出安全整数范围。");
  for (let count = 0; count < amount; count++) bag.consumeAt(slotIndex);
  wallet.grantSilver(quote.total);
  market.commit(quote);
  return quote;
}

/**
 * Bag expansion: the Nth expansion costs N bundle items, or the live market price of buying N bundles. Paying in silver
 * counts as a purchase and moves the bundle's market price.
 */
export function expansionQuote(market: TradeMarket, bundle: TradeGoodPrice, expansions: number): { bundles: number; quote: TradeQuote } {
  const bundles = expansions + 1;
  return { bundles, quote: market.quote(bundle.itemId, bundle.buyPrice, "buy", bundles) };
}

export function payExpansion(
  market: TradeMarket,
  bundle: TradeGoodPrice & { label: string },
  expansions: number,
  payment: unknown,
  wallet: Pick<TradeWallet, "spendSilver">,
  bag: Pick<TradeBag, "countItem" | "consumeItem">,
): { payment: "bundle" | "silver"; bundles: number; silverSpent: number } {
  if (payment !== "bundle" && payment !== "silver") throw new Error(`请选择用${bundle.label}或银两扩充背包。`);
  const bundles = expansions + 1;
  let silverSpent = 0;
  if (payment === "bundle") {
    const held = bag.countItem(bundle.itemId);
    if (held < bundles) throw new PlayerError(`${bundle.label}不足：第${bundles}次扩充需要 ${bundles} 个，背包里有 ${held} 个。`);
    bag.consumeItem(bundle.itemId, bundles);
  } else {
    const quote = market.quote(bundle.itemId, bundle.buyPrice, "buy", bundles);
    wallet.spendSilver(quote.total);
    market.commit(quote);
    silverSpent = quote.total;
  }
  return { payment, bundles, silverSpent };
}
