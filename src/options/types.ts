import type { OptionQuote, Trade, Venue } from "@/core/types";

/** Venues that list options. */
export const OPTION_VENUES = ["deribit", "bybit", "okx", "binance"] as const satisfies readonly Venue[];
export type OptionVenue = (typeof OPTION_VENUES)[number];

export interface VenueStatus {
  ok: boolean;
  count: number;
  error?: string;
  /** ms timestamp of the data served (may be stale on venue failure). */
  asOf?: number;
}

/** GET /api/options/chain */
export interface OptionChainResponse {
  base: string;
  quotes: OptionQuote[];
  venues: Partial<Record<OptionVenue, VenueStatus>>;
  /** Spot / index price used as the reference for the chain. */
  spot: number;
  timestamp: number;
}

/** GET /api/options/underlyings */
export interface UnderlyingInfo {
  base: string;
  venues: OptionVenue[];
}

/** A trade print in an option, with contract details for flow tables. */
export interface OptionTrade extends Trade {
  venue: OptionVenue;
  base: string;
  strike: number;
  expiry: number;
  optionType: "call" | "put";
  /** Premium paid in USD (price × size, converted). */
  premiumUsd: number;
  /** Underlying index at the time of the trade. */
  indexPrice: number;
  tradeId: string;
}

/** History kinds served by GET /api/options/history. */
export type OptionHistoryKind = "dvol" | "rv" | "ohlc" | "trades" | "metric";
