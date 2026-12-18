/**
 * Indicator catalog (no KLineChart import, so ⌘K and the dialog can load it
 * cheaply). Registrations of the custom indicators live in indicators.ts.
 */
export type IndicatorCategory = "Trend" | "Momentum" | "Volatility" | "Volume" | "Crypto derivatives";

export interface IndicatorInput {
  label: string;
  default: number;
  min?: number;
  max?: number;
  step?: number;
}

export interface IndicatorDef {
  name: string;
  title: string;
  category: IndicatorCategory;
  pane: "main" | "sub";
  description: string;
  inputs?: IndicatorInput[];
  keywords?: string[];
  /** Doesn't count against the anonymous indicator limit. */
  free?: boolean;
  /** Needs backfilled derivatives data from /api/backfill/*. */
  derivs?: boolean;
  /** Not a real indicator: opens a drawing tool instead. */
  drawingTool?: string;
}

const L = (label: string, d: number, min = 1, max = 500, step = 1): IndicatorInput => ({ label, default: d, min, max, step });

export const INDICATORS: IndicatorDef[] = [
  // ---------- Trend ----------
  { name: "MA", title: "Moving Average", category: "Trend", pane: "main", description: "Simple moving averages (4 lengths).", inputs: [L("MA 1", 5), L("MA 2", 10), L("MA 3", 30), L("MA 4", 60)], keywords: ["sma"] },
  { name: "EMA", title: "Exponential Moving Average", category: "Trend", pane: "main", description: "Exponential moving averages (3 lengths).", inputs: [L("EMA 1", 6), L("EMA 2", 12), L("EMA 3", 20)] },
  { name: "HMA", title: "Hull Moving Average", category: "Trend", pane: "main", description: "Low-lag weighted moving average.", inputs: [L("Length", 21)] },
  { name: "VWAP", title: "VWAP (session)", category: "Trend", pane: "main", description: "Volume-weighted average price, reset each UTC day or week, with σ bands.", inputs: [L("Reset (0 day, 1 week)", 0, 0, 1), L("Band σ", 1, 0, 5, 0.5)], keywords: ["volume weighted"] },
  { name: "AVWAP", title: "Anchored VWAP", category: "Trend", pane: "main", description: "VWAP from a bar you click on the chart (drawing tool).", drawingTool: "anchoredVwap", keywords: ["anchor", "vwap"] },
  { name: "SUPERTREND", title: "Supertrend", category: "Trend", pane: "main", description: "ATR trailing stop that flips with trend.", inputs: [L("ATR length", 10), L("Multiplier", 3, 0.5, 20, 0.1)] },
  { name: "ICHIMOKU", title: "Ichimoku Cloud", category: "Trend", pane: "main", description: "Tenkan, Kijun, Senkou spans with cloud, Chikou.", inputs: [L("Tenkan", 9), L("Kijun", 26), L("Senkou B", 52), L("Displacement", 26)] },
  { name: "SAR", title: "Parabolic SAR", category: "Trend", pane: "main", description: "Stop and reverse dots.", inputs: [L("Start", 2), L("Step", 2), L("Max", 20)] },
  { name: "BBI", title: "Bull and Bear Index", category: "Trend", pane: "main", description: "Average of four moving averages.", inputs: [L("1", 3), L("2", 6), L("3", 12), L("4", 24)] },
  { name: "ZIGZAG", title: "ZigZag", category: "Trend", pane: "main", description: "Connects swing highs and lows beyond a % deviation.", inputs: [L("Deviation %", 3, 0.1, 50, 0.1)] },
  { name: "PIVOTS", title: "Pivot Points", category: "Trend", pane: "main", description: "Classic floor pivots (P, R1–R3, S1–S3) from the prior day or week.", inputs: [L("Period (0 day, 1 week)", 0, 0, 1)] },
  { name: "ADX", title: "ADX / DMI", category: "Trend", pane: "sub", description: "Average directional index with +DI / −DI.", inputs: [L("Length", 14)] },
  { name: "DMA", title: "Different of MA", category: "Trend", pane: "sub", description: "Difference of two MAs and its average.", inputs: [L("Short", 10), L("Long", 50), L("Signal", 10)] },
  { name: "TRIX", title: "TRIX", category: "Trend", pane: "sub", description: "Triple-smoothed EMA rate of change.", inputs: [L("Length", 12), L("Signal", 9)] },

  // ---------- Momentum ----------
  { name: "RSI", title: "Relative Strength Index", category: "Momentum", pane: "sub", description: "RSI (3 lengths).", inputs: [L("RSI 1", 6), L("RSI 2", 12), L("RSI 3", 24)] },
  { name: "STOCHRSI", title: "Stochastic RSI", category: "Momentum", pane: "sub", description: "Stochastic of RSI with %K / %D.", inputs: [L("RSI length", 14), L("Stoch length", 14), L("%K smooth", 3), L("%D smooth", 3)] },
  { name: "MACD", title: "MACD", category: "Momentum", pane: "sub", description: "Moving average convergence / divergence.", inputs: [L("Fast", 12), L("Slow", 26), L("Signal", 9)] },
  { name: "KDJ", title: "KDJ (Stochastic)", category: "Momentum", pane: "sub", description: "Stochastic oscillator with J line.", inputs: [L("Length", 9), L("K", 3), L("D", 3)], keywords: ["stochastic"] },
  { name: "CCI", title: "Commodity Channel Index", category: "Momentum", pane: "sub", description: "Deviation of price from its average.", inputs: [L("Length", 20)] },
  { name: "WR", title: "Williams %R", category: "Momentum", pane: "sub", description: "Williams percent range.", inputs: [L("1", 6), L("2", 10), L("3", 14)] },
  { name: "ROC", title: "Rate of Change", category: "Momentum", pane: "sub", description: "Percent change over N bars.", inputs: [L("Length", 12), L("Signal", 6)] },
  { name: "MTM", title: "Momentum", category: "Momentum", pane: "sub", description: "Price change over N bars.", inputs: [L("Length", 12), L("Signal", 6)] },
  { name: "AO", title: "Awesome Oscillator", category: "Momentum", pane: "sub", description: "5/34 median-price MA difference.", inputs: [L("Fast", 5), L("Slow", 34)] },
  { name: "BIAS", title: "Bias", category: "Momentum", pane: "sub", description: "Distance of price from its MAs.", inputs: [L("1", 6), L("2", 12), L("3", 24)] },
  { name: "PSY", title: "Psychological Line", category: "Momentum", pane: "sub", description: "Share of up bars.", inputs: [L("Length", 12), L("Signal", 6)] },
  { name: "BRAR", title: "BRAR", category: "Momentum", pane: "sub", description: "Sentiment (BR / AR).", inputs: [L("Length", 26)] },
  { name: "CR", title: "CR (Energy)", category: "Momentum", pane: "sub", description: "Middle-price energy index.", inputs: [L("Length", 26), L("MA 1", 10), L("MA 2", 20), L("MA 3", 40), L("MA 4", 60)] },

  // ---------- Volatility ----------
  { name: "BOLL", title: "Bollinger Bands", category: "Volatility", pane: "main", description: "MA ± k standard deviations.", inputs: [L("Length", 20), L("StdDev", 2, 0.5, 10, 0.1)], keywords: ["bb", "bands"] },
  { name: "KELTNER", title: "Keltner Channels", category: "Volatility", pane: "main", description: "EMA ± k × ATR.", inputs: [L("EMA length", 20), L("Multiplier", 2, 0.5, 10, 0.1), L("ATR length", 10)] },
  { name: "DONCHIAN", title: "Donchian Channels", category: "Volatility", pane: "main", description: "Highest high / lowest low over N bars.", inputs: [L("Length", 20)] },
  { name: "ATR", title: "Average True Range", category: "Volatility", pane: "sub", description: "Wilder's average true range.", inputs: [L("Length", 14)] },

  // ---------- Volume ----------
  { name: "VOL", title: "Volume", category: "Volume", pane: "sub", description: "Volume bars with moving averages. Free: doesn't count against the limit.", inputs: [L("MA 1", 5), L("MA 2", 10), L("MA 3", 20)], free: true },
  { name: "VPVR", title: "Volume Profile (visible range)", category: "Volume", pane: "main", description: "Volume by price for the bars on screen, with POC and value area.", inputs: [L("Rows", 24, 6, 200), L("Value area %", 70, 10, 100), L("Width %", 25, 5, 60)], keywords: ["profile", "vpvr", "poc"] },
  { name: "OBV", title: "On Balance Volume", category: "Volume", pane: "sub", description: "Cumulative signed volume.", inputs: [L("MA", 30)] },
  { name: "PVT", title: "Price Volume Trend", category: "Volume", pane: "sub", description: "Volume weighted by percent change." },
  { name: "VR", title: "Volume Ratio", category: "Volume", pane: "sub", description: "Up vs down volume ratio.", inputs: [L("Length", 26), L("MA", 6)] },
  { name: "EMV", title: "Ease of Movement", category: "Volume", pane: "sub", description: "Price change relative to volume.", inputs: [L("Length", 14), L("MA", 9)] },
  { name: "AVP", title: "Average Price", category: "Volume", pane: "main", description: "Cumulative turnover / volume." },

  // ---------- Crypto derivatives (backfilled) ----------
  { name: "LIQ", title: "Liquidations", category: "Crypto derivatives", pane: "sub", description: "USD notional. Liquidated longs below zero, shorts above. Gate stats (5m+), recent OKX linear orders, recorded Bybit and sampled Binance streams. Gaps are unknown.", derivs: true, keywords: ["forced orders", "liquidations"] },
  { name: "OI", title: "Open Interest", category: "Crypto derivatives", pane: "sub", description: "Open interest history from the venue (Binance: last 30 days).", derivs: true, keywords: ["oi", "interest"] },
  { name: "FUNDING", title: "Funding Rate", category: "Crypto derivatives", pane: "sub", description: "Realised funding rate per interval, in %.", derivs: true, keywords: ["funding"] },
  { name: "PFUNDING", title: "Predicted Funding", category: "Crypto derivatives", pane: "sub", description: "Funding implied by the premium index over the running 8h window (Binance, Bybit).", inputs: [L("Interval hours", 8, 1, 8), L("Interest % / interval", 0.01, 0, 0.1, 0.001)], derivs: true, keywords: ["premium", "funding"] },
  { name: "LSR", title: "Long/Short Ratio", category: "Crypto derivatives", pane: "sub", description: "Global long/short account ratio.", derivs: true, keywords: ["long short", "ratio", "positioning"] },
  { name: "CVD", title: "Cumulative Volume Delta", category: "Crypto derivatives", pane: "sub", description: "Taker buy − sell volume, cumulative (Binance taker data; elsewhere estimated from bars).", inputs: [L("Reset (0 never, 1 daily)", 0, 0, 1)], derivs: true, keywords: ["delta", "taker", "orderflow"] },
  { name: "BASIS", title: "Basis vs Index", category: "Crypto derivatives", pane: "sub", description: "Contract price minus index price, in % (or absolute).", inputs: [L("Mode (0 %, 1 abs)", 0, 0, 1)], derivs: true, keywords: ["premium", "spot", "index"] },
];

export const INDICATOR_BY_NAME = Object.fromEntries(INDICATORS.map((d) => [d.name, d])) as Record<string, IndicatorDef>;

export const defaultParams = (name: string) => INDICATOR_BY_NAME[name]?.inputs?.map((i) => i.default);

