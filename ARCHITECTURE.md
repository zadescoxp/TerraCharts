# TerraCharts architecture

Open-source terminal for crypto **futures, perpetuals and options** (coins and
US-stock / commodity perps listed on crypto venues). Modern, dark, LuxAlgo /
OpenMarket-style UI in **Host Grotesk**.

Stack: Next.js 16 (App Router) · React 19 · Tailwind 4 · zustand ·
**dockview** (resizable, tabbed, splittable, floating windows) · **KLineChart v10**
(charting, drawing overlays, indicators) · **cmdk** (⌘K / Ctrl K) ·
**Better Auth** + **SQLite** (better-sqlite3) · Siebly exchange SDKs
(`binance`, `bybit-api`, `okx-api`) + Deribit public API.

Run: `npm run dev` → http://localhost:3300 · Typecheck: `npm run typecheck`.

> Next 16 differs from older Next: read `node_modules/next/dist/docs/` before
> using an API you are unsure of (e.g. `middleware` is now `proxy.ts`).

## Layout

```
app/                      Next routes
  api/instruments         GET all futures+perp instruments
  api/backfill/klines     GET candles (read-through SQLite cache)
  api/...                 more backfill / options / auth routes
src/core/                 shared contracts — change with care
  types.ts                Instrument, Candle, SeriesPoint, OptionQuote, Greeks, Trade
  panels.ts               panel registry (registerPanel / PanelProps)
  commands.ts             ⌘K command registry (registerCommand)
  workspace.ts            dockview api, link channels, openPanel()
  entitlements.ts         gate(feature) + sign-in prompt state, ANON_LIMITS
src/shell/                top bar, ⌘K palette, sign-in dialog, layouts, status bar
src/panels/<name>/        one folder per window type; index.ts registers it
src/panels/index.ts       one import line per panel module (append-only)
src/data/                 client data: instrument cache, live WS streams
src/server/               server only: db.ts (SQLite), venues/*, backfill/*
```

## Contracts

- **Instrument ids** are `${venue}:${kind}:${venueSymbol}`, e.g. `binance:perp:BTCUSDT`,
  `deribit:option:BTC-27MAR26-100000-C`.
- **Panels**: a folder in `src/panels/`, whose `index.ts` calls `registerPanel({...})`
  with a `lazy()` component. Components receive `PanelProps` (`params`,
  `updateParams`, `setTitle`). Persist all per-window state in `params` (it is
  saved with the layout).
- **Link channels**: panels have `params.channel` (terra/teal/violet/amber).
  Read the instrument with `useWorkspace(s => s.channels[channel])`; options
  panels use `optionsUnderlying[channel]`. Use `ChannelDot` / `InstrumentButton`
  from `src/panels/common/PanelToolbar.tsx`.
- **Commands**: `registerCommand({ id, group, title, run })` for ⌘K.
- **Gating**: call `gate("extra-indicator" | "grid-layout" | ...)` before a gated
  action. No-login users can see all data and charts, open up to
  `ANON_LIMITS.panels` windows and add `ANON_LIMITS.indicatorsPerChart` indicator.
- **Backfill is mandatory**: every time-series a panel shows must load history
  from a `/api/backfill/*` route first, then append live data. Routes return
  `BackfillResponse<T>` (`data` oldest→newest, `hasMore` for paging back) and
  cache closed history in SQLite (`candles` / `series` tables in `src/server/db.ts`).
- **Design**: use tokens from `app/globals.css` (`bg-surface`, `border-line`,
  `text-muted`, `text-up`, `text-down`, `text-terra` ...). Numbers use `.num`
  (tabular). No new fonts. Dense, quiet, hairline borders; colour = meaning.

## Data sources

| Data | Source |
|---|---|
| Perp/futures instruments, klines, OI, funding | Binance USDM, Bybit linear, OKX swap/futures via Siebly SDKs; Deribit public API |
| Live candles / trades / tickers | venue WebSockets from the browser (`src/data/live/`) |
| Options chains, Greeks, IV, OI | **Deribit** (`get_book_summary_by_currency`, `ticker`), **Bybit** `getTickers({category:'option'})` (Siebly), **OKX** `opt-summary` (Siebly), **Binance** `eapi/v1/mark` (REST) |
| Options history (backfill) | Deribit `get_volatility_index_data` (DVOL), `get_tradingview_chart_data` per option, `get_last_trades_by_currency_and_time` (flow); Bybit `getHistoricalVolatility`; our own SQLite snapshots of chain-level metrics (ATM IV, skew, GEX, P/C) taken on a schedule so they have history |

## Workstreams

| Stream | Owns |
|---|---|
| core (master) | `src/core`, `src/shell`, `app/layout.tsx`, `app/globals.css`, merges |
| charting | `src/panels/chart/**`, `src/charting/**` (drawing toolbar, indicator library, custom crypto indicators), `app/api/backfill/{oi,funding,...}` |
| options | `src/panels/options-*/**`, `src/options/**` (math, normalisers), `src/server/options/**`, `app/api/options/**` |
| auth | `src/auth/**`, `app/api/auth/**`, `proxy.ts`, `app/(auth)/**`, `src/shell/SignInDialog.tsx`, saved workspaces API |
| markets | `src/panels/{market-watch,funding,basis,...}/**`, `src/server/venues/**`, `src/data/live/**`, `app/api/markets/**` |

Shared files you may touch with small, additive edits only: `src/panels/index.ts`
(one import line), `src/core/types.ts` (add, never rename), `package.json`.
