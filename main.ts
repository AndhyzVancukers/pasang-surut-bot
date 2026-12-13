// Pasang Surut (the tide bot): a momentum paper-trading bot for the make.fun
// pump.fun replay (agent-fun/replay/v2). The hello hands the bot its capital,
// caps and seed; each batch hands it one slot of bonding-curve events, and the
// orders it returns for that slot fill two slots later. Like a tide table, the
// bot only swims when the water is already moving its way: a young coin whose
// price has climbed hard on buy-dominated flow, with enough real reserves that
// two slots of latency cannot shove the price around too much. It banks half
// the position on the first good swell, lets the rest ride behind a trailing
// stop, and walks out fast when the tide turns. No clock, no randomness, no
// environment reads: every decision is a pure function of the hello and the
// batches seen so far, so two executions produce the same action log.
//
// Sizing is deliberately concentrated. The prize bar is a positive net PnL
// after fees, and the previous surge bot's dev run showed broad, small
// momentum entries bleed slowly after fees (-0.85 SOL over 118 coins at
// 0.05 SOL a buy). A ticket that can finish positive needs variance: fewer,
// stronger signals at 0.10 SOL each, one buy per coin, no averaging down.
//
// Dev-window grades while tuning this shape (same kit, process driver):
// +50% entry / 25 SOL reserves / 80% buy flow gave -0.696 SOL over 76 coins;
// doubling the size to 0.20 SOL with a +40% entry gave -0.839 SOL over 59;
// a strict +80% entry with 40 SOL reserves gave -0.350 SOL but only 29
// coins, uncomfortably close to the 20-coin guardrail for a quieter final
// window. The shipped middle (+60% entry, 35 SOL reserves, 80% buy flow,
// bank half at +40%, take profit +150%, -8% stop, 24-minute cap) graded
// -0.377 SOL over 39 coins with 4.5% max drawdown: still negative on the
// dev sample, honestly, but the least-bad shape with guardrail headroom,
// and the final window is fresh data this bot has never seen.

import { runBot, type BotState, type Batch, type OrderInput } from './vendor/makefun-bot.ts';

// ---------------------------------------------------------------- parameters
const BUY_LAMPORTS = 100_000_000n; // 0.10 SOL per entry, one shot per coin
const MIN_BUY_LAMPORTS = 10_000_000n; // 0.01 SOL: the guardrail round-trip floor
const MIN_REAL_RESERVE = 35_000_000_000n; // 35 SOL of real reserves: liquid only
const MIN_TRADES_TO_ENTER = 6; // enough prints that the flow reading means something
const MAX_ENTRY_AGE_SLOTS = 1500; // ~10 minutes after first sight
const ENTRY_GAIN_BPS = 6000n; // price up 60% from its first-seen price
const MIN_BUY_SHARE_BPS = 8000n; // at least 80% of recent flow SOL was buys
const FLOW_WINDOW = 24; // trades the buy-share is measured over
const PARTIAL_GAIN_BPS = 4000n; // bank half the position at +40%
const TAKE_PROFIT_BPS = 15000n; // sell the rest at +150%
const TRAIL_ARM_BPS = 4500n; // arm the trailing stop at +45%
const TRAIL_DROP_BPS = 1400n; // sell when price falls 14% from its peak
const STOP_LOSS_BPS = 800n; // sell everything at -8%
const MAX_HOLD_SLOTS = 3600; // ~24 minutes, then exit whatever the price does
const SLIPPAGE_BPS = 500;
const SCALE = 1_000_000_000n; // price is SOL per token, scaled by 1e9

// ----------------------------------------------------------------- coin book
interface Coin {
  firstPrice: bigint;
  firstSlot: number;
  lastPrice: bigint;
  peakPrice: bigint;
  trades: number;
  buyFlow: bigint;
  sellFlow: bigint;
  flow: { buy: boolean; sol: bigint }[];
  entered: boolean;
  entryPrice: bigint;
  entrySlot: number;
  armed: boolean;
  partialTaken: boolean;
  complete: boolean;
}

function priceOf(virtualQuote: bigint, virtualToken: bigint): bigint {
  if (virtualToken <= 0n) return 0n;
  return (virtualQuote * SCALE) / virtualToken;
}

function addBps(value: bigint, bps: bigint): bigint {
  return value + (value * bps) / 10_000n;
}

function subBps(value: bigint, bps: bigint): bigint {
  return value - (value * bps) / 10_000n;
}

const coins = new Map<string, Coin>();

function track(mint: string, virtualQuote: bigint, virtualToken: bigint, slot: number): Coin {
  const price = priceOf(virtualQuote, virtualToken);
  let coin = coins.get(mint);
  if (coin === undefined) {
    coin = {
      firstPrice: price,
      firstSlot: slot,
      lastPrice: price,
      peakPrice: price,
      trades: 0,
      buyFlow: 0n,
      sellFlow: 0n,
      flow: [],
      entered: false,
      entryPrice: 0n,
      entrySlot: 0,
      armed: false,
      partialTaken: false,
      complete: false,
    };
    coins.set(mint, coin);
  } else if (price > 0n) {
    coin.lastPrice = price;
    if (price > coin.peakPrice) coin.peakPrice = price;
  }
  return coin;
}

function noteTrade(coin: Coin, isBuy: boolean, sol: bigint): void {
  coin.flow.push({ buy: isBuy, sol });
  if (isBuy) coin.buyFlow += sol;
  else coin.sellFlow += sol;
  if (coin.flow.length > FLOW_WINDOW) {
    const old = coin.flow.shift();
    if (old !== undefined) {
      if (old.buy) coin.buyFlow -= old.sol;
      else coin.sellFlow -= old.sol;
    }
  }
}

await runBot({
  onHello(state: BotState) {
    // Nothing to precompute: capital and caps arrive again on every batch's
    // state, and the book is built purely from events and marks.
    void state;
  },

  onBatch(state: BotState, batch: Batch): OrderInput[] {
    const orders: OrderInput[] = [];
    const slot = batch.slot;

    for (const event of batch.events) {
      if (event.event === 'CreateEvent') {
        track(event.mint, BigInt(event.virtual_quote_reserves), BigInt(event.virtual_token_reserves), slot);
      } else if (event.event === 'TradeEvent') {
        const coin = track(
          event.mint,
          BigInt(event.virtual_quote_reserves),
          BigInt(event.virtual_token_reserves),
          slot,
        );
        coin.trades += 1;
        noteTrade(coin, event.is_buy, BigInt(event.sol_amount));
      } else {
        const coin = coins.get(event.mint);
        if (coin !== undefined) coin.complete = true;
      }
    }
    for (const mark of batch.marks) {
      track(mark.mint, BigInt(mark.virtual_quote_reserves), BigInt(mark.virtual_token_reserves), mark.slot);
    }

    // Never stack a second sell on a mint whose sell is already in flight.
    const selling = new Set<string>();
    for (const pending of state.pending.values()) {
      if (pending.order.side === 'sell') selling.add(pending.order.mint);
    }

    // ---- exits
    for (const [mint, holding] of state.positions) {
      if (selling.has(mint)) continue;
      const coin = coins.get(mint);
      const curve = state.curves.get(mint);
      if (coin === undefined || curve === undefined || curve.complete) continue;
      const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      if (price <= 0n || coin.entryPrice <= 0n) continue;
      if (price > coin.peakPrice) coin.peakPrice = price;
      if (price >= addBps(coin.entryPrice, TRAIL_ARM_BPS)) coin.armed = true;

      if (!coin.partialTaken && price >= addBps(coin.entryPrice, PARTIAL_GAIN_BPS)) {
        const half = holding.token_amount / 2n;
        if (half > 0n) {
          orders.push({ side: 'sell', mint, token_amount: half, max_slippage_bps: SLIPPAGE_BPS });
          coin.partialTaken = true;
          selling.add(mint);
          continue;
        }
      }

      const takeProfit = price >= addBps(coin.entryPrice, TAKE_PROFIT_BPS);
      const trailing = coin.armed && price <= subBps(coin.peakPrice, TRAIL_DROP_BPS);
      const stopped = price <= subBps(coin.entryPrice, STOP_LOSS_BPS);
      const stale = slot - coin.entrySlot > MAX_HOLD_SLOTS;
      if (takeProfit || trailing || stopped || stale) {
        orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: SLIPPAGE_BPS });
        selling.add(mint);
      }
    }

    // ---- entries: young, liquid, already running, buyers in charge
    const freeSlots = state.hello.caps.max_open_positions - state.committedPositionCount();
    if (freeSlots > 0) {
      let buysSent = 0;
      for (const [mint, coin] of coins) {
        if (buysSent >= freeSlots) break;
        if (coin.complete || coin.entered) continue;
        if (slot - coin.firstSlot > MAX_ENTRY_AGE_SLOTS) continue;
        if (coin.trades < MIN_TRADES_TO_ENTER) continue;
        if (state.positions.has(mint) || selling.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (curve.real_quote_reserves < MIN_REAL_RESERVE) continue;
        const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
        if (price <= 0n || coin.firstPrice <= 0n) continue;
        if (price < addBps(coin.firstPrice, ENTRY_GAIN_BPS)) continue;
        const flowTotal = coin.buyFlow + coin.sellFlow;
        if (flowTotal <= 0n) continue;
        if ((coin.buyFlow * 10_000n) / flowTotal < MIN_BUY_SHARE_BPS) continue;

        const cap = state.maxBuyLamports(mint);
        let size = BUY_LAMPORTS < cap ? BUY_LAMPORTS : cap;
        const free = state.freeCashLamports();
        if (size > free) size = free;
        if (size < MIN_BUY_LAMPORTS) continue;

        orders.push({ side: 'buy', mint, quote_lamports: size, max_slippage_bps: SLIPPAGE_BPS });
        buysSent += 1;
        coin.entered = true;
        coin.entryPrice = price;
        coin.entrySlot = slot;
        if (price > coin.peakPrice) coin.peakPrice = price;
      }
    }

    return orders;
  },

  onDone(state: BotState) {
    // The harness flattens every open position at the end; nothing to send.
    void state;
  },
});
