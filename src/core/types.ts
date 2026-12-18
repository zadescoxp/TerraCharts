/**
 * Shared contracts for TerraCharts. Every panel, adapter and API route speaks
 * these types. Change them only with care: several workstreams depend on them.
 */

export const VENUES = ["binance", "bybit", "okx", "deribit", "hyperliquid", "bitget", "gate"] as const;
export type Venue = (typeof VENUES)[number];

/** What kind of contract an instrument is. Spot is used only as a reference (basis, index). */
export type ContractKind = "perp" | "future" | "option" | "spot";

/** Underlying asset class: crypto coins, or US stocks/ETFs/pre-IPO traded as crypto perps. */
export type AssetClass = "crypto" | "us-stock" | "commodity" | "fx";

export interface Instrument {
  /** Globally unique id: `${venue}:${kind}:${venueSymbol}`, e.g. `binance:perp:BTCUSDT`. */
  id: string;
  venue: Venue;
  kind: ContractKind;
  /** The venue's own symbol, used for API calls. */
  venueSymbol: string;
  /** Underlying base, normalised upper-case: BTC, ETH, NVDA. */
  base: string;
  /** Quote / settlement currency: USDT, USDC, USD. */
  quote: string;
  assetClass: AssetClass;
  /** Inverse (coin-margined) or linear. */
  linear: boolean;
  /** Expiry in ms since epoch, for futures and options. */
  expiry?: number;
  /** Options only. */
  strike?: number;
  optionType?: "call" | "put";
  tickSize: number;
  /** Contract multiplier / lot step. */
  stepSize: number;
  pricePrecision: number;
  /** Display label, e.g. "BTC-PERP · Binance". */
  label: string;
  /** Human name of the underlying ("NVIDIA", "Bitcoin"), when known. Added by markets. */
  name?: string;
  /** Logo URL under /logos, when one is bundled. */
  logo?: string;
  /** Extra search terms ("nvidia", "google", "gold"). */
  aliases?: string[];
  /** Sub-market on a venue, e.g. a Hyperliquid HIP-3 builder dex ("xyz"). */
  dex?: string;
  /** Contract value in base units per contract (Gate, OKX); 1 when sizes are in base. */
  contractSize?: number;
}

/**
 * Live/snapshot market stats for one perp or future (markets workstream).
 * Prices in quote; `volume24h` and `openInterest` in USD notional.
 */
export interface MarketTicker {
  instrumentId: string;
  last: number;
  mark?: number;
  index?: number;
  /** 24h change as a fraction (0.012 = +1.2%). */
  change24h?: number;
  high24h?: number;
  low24h?: number;
  /** 24h quote volume (USD). */
  volume24h?: number;
  /** Open interest notional (USD). */
  openInterest?: number;
  /** Current/predicted funding rate per interval, as a fraction. */
  funding?: number;
  fundingIntervalH?: number;
  nextFundingTime?: number;
  time: number;
}

/** Resolution codes shared by API routes and the chart. */
export type Resolution =
  | "1m" | "3m" | "5m" | "15m" | "30m"
  | "1h" | "2h" | "4h" | "6h" | "12h"
  | "1d" | "1w";

export const RESOLUTION_MS: Record<Resolution, number> = {
  "1m": 60_000, "3m": 180_000, "5m": 300_000, "15m": 900_000, "30m": 1_800_000,
  "1h": 3_600_000, "2h": 7_200_000, "4h": 14_400_000, "6h": 21_600_000, "12h": 43_200_000,
  "1d": 86_400_000, "1w": 604_800_000,
};

/** One OHLCV bar. `time` is the bar open in ms. `volume` in base units, `turnover` in quote. */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover?: number;
}

/** A generic timestamped value series point (OI, funding, basis, IV, DVOL...). */
export interface SeriesPoint {
  time: number;
  value: number;
}

/** Response envelope for every backfill route. */
export interface BackfillResponse<T> {
  instrumentId: string;
  resolution?: Resolution;
  data: T[];
  /** True when older data exists before data[0]; the client may page backwards. */
  hasMore: boolean;
  source: Venue | "cache";
}

export interface Greeks {
  delta: number;
  gamma: number;
  vega: number;
  theta: number;
  rho?: number;
}

/** A live or snapshot quote for one option contract, normalised across venues. */
export interface OptionQuote {
  instrumentId: string;
  venue: Venue;
  base: string;
  expiry: number;
  strike: number;
  optionType: "call" | "put";
  /** Prices in USD (venue coin prices are converted with the underlying). */
  bid?: number;
  ask?: number;
  mark: number;
  last?: number;
  /** Implied vols as decimals (0.55 = 55%). */
  bidIv?: number;
  askIv?: number;
  markIv: number;
  greeks: Greeks;
  /** Open interest in contracts (base units). */
  openInterest: number;
  volume24h?: number;
  underlyingPrice: number;
  timestamp: number;
}

/** A single trade print (futures, perps, options). */
export interface Trade {
  instrumentId: string;
  time: number;
  price: number;
  size: number;
  side: "buy" | "sell";
  /** Options: IV at trade, decimal. */
  iv?: number;
  block?: boolean;
}
