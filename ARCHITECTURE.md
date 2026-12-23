# TerraCharts architecture

Open-source terminal for crypto **futures, perpetuals and options** (coins and
US-stock / commodity perps listed on crypto venues). Modern, dark, LuxAlgo /
OpenMarket-style UI in **Host Grotesk**.

Stack: Next.js 16 (App Router) · React 19 · Tailwind 4 · zustand ·
**dockview** (resizable, tabbed, splittable, floating windows) · **KLineChart v10**
(charting, drawing overlays, indicators) · **cmdk** (⌘K / Ctrl K) ·
**Kinde** sign-in, or Better Auth email accounts when Kinde is not configured, + **SQLite** (better-sqlite3) · Siebly exchange SDKs
(`binance`, `bybit-api`, `okx-api`) + Deribit public API.

Run: `npm run dev` → http://localhost:3300 · Typecheck: `npm run typecheck`.

> Next 16 differs from older Next: read `node_modules/next/dist/docs/` before
> using an API you are unsure of (e.g. `middleware` is now `proxy.ts`).

## Layout

```
app/                      Next routes: / is the landing page, /terminal the app
  api/instruments         GET all futures+perp instruments
  api/backfill/klines     GET candles (read-through SQLite cache)
  api/...                 more backfill / options / auth routes
src/core/                 shared contracts — change with care
  types.ts                Instrument, Candle, SeriesPoint, OptionQuote, Greeks, Trade
  panels.ts               panel registry (registerPanel / PanelProps)
  commands.ts             ⌘K command registry (registerCommand)
  workspace.ts            dockview api, link channels, openPanel()
  docks.ts                the panels below and beside the windows
  entitlements.ts         gate(feature) + sign-in prompt state, ANON_LIMITS
src/landing/              landing page: heat field, live windows, scroll motion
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
- **Landing page** (`src/landing/`): `engine.ts` runs one frame loop that moves the
  windows and draws the heat (`shader.ts`). Components register what is warm, or
  must stay cool behind text, in `scene.ts`. `LiveWindow` shows a real panel with
  live data and saves nothing. Keep wording short.
- **Commands**: `registerCommand({ id, group, title, run })` for ⌘K.
- **Gating**: call `gate("extra-indicator" | "grid-layout" | ...)` before a gated
  action. Guests get `GUEST_PANELS` (chart, watchlist, option chain) within `ANON_LIMITS`.
  Lock what is already on screen with `useGuest()`. Gates are on unless
  `NEXT_PUBLIC_AUTH_GATES=off`. Browser tests of other features set
  `localStorage["terra.dev.gates"] = "off"`, which only development builds read.
- **Auth / session**: `/api/auth/*` is served by Kinde (`src/auth/kinde.ts`) when
  all four `KINDE_*` variables are set, otherwise by Better Auth
  (`src/auth/server.ts`). Setting only some of them is an error. `get-session`
  has one shape for both. `proxy.ts` refreshes expiring Kinde tokens. Saved data
  is keyed by user id, and no Kinde profile details are copied to our database.
  Tables are created on first request. Client code reads the user
  from `useEntitlements` (`signedIn`, `user`); `src/shell/AccountMenu.tsx` keeps
  it in sync. Server routes get the user with `requireUser(req)` from
  `src/auth/session.ts` (401 when signed out, 403 on cross-origin writes).
- **Per-user prefs** (`/api/user/prefs`, signed-in only) — a generic JSON
  key/value store for drawings sync, alerts, strategies, settings. Keys match
  `^[A-Za-z0-9][A-Za-z0-9:._-]{0,127}$`; namespace them by stream, e.g.
  `drawings:binance:perp:BTCUSDT`, `alerts`, `options:strategies`. Values ≤ 512 KB,
  ≤ 500 keys per user. Client: `prefsApi` from `src/auth/client.ts`.
  - `GET /api/user/prefs[?prefix=drawings:|?keys=a,b]` → `{ prefs: { [key]: { value, updatedAt } } }`
  - `GET /api/user/prefs/:key` → `{ key, value, updatedAt }` or 404
  - `PUT /api/user/prefs/:key` body `{ value }` → upsert, returns `{ key, value, updatedAt }`
  - `DELETE /api/user/prefs/:key` → `{ ok }`
  - Reserved: `workspace.current` (the auto-synced layout, owned by auth).
- **Saved workspaces** (`gate("save-layout")`): `GET/POST /api/workspaces`,
  `GET/PUT/DELETE /api/workspaces/:id`. A workspace is
  `{ id, name, layout: dockview api.toJSON(), links: { channels, optionsUnderlying } }`.
  Client helpers in `src/auth/workspaces.ts` (`openWorkspacesDialog`, `saveWorkspaceAs`, `openWorkspace` …).
- **Backfill is mandatory**: every time-series a panel shows must load history
  from a `/api/backfill/*` route first, then append live data. Routes return
  `BackfillResponse<T>` (`data` oldest→newest, `hasMore` for paging back) and
  cache closed history in SQLite (`candles` / `series` tables in `src/server/db.ts`).
- **Failure handling**: venue calls go through `withTimeout`. Identical candle
  requests share one venue call. Live candle pages are never browser-cached.
  A chart refills missed bars after a reconnect (`onGap` in `live/klines.ts`),
  and failed history requests retry. `PanelBoundary` confines a crash to one
  window. `/api/health` reports the database and each venue's price feed, and
  the status bar shows any feed that is down, delayed or silent.
- **Settings** (`src/core/settings.ts`): app-wide preferences. A chart's own
  `params.settings` holds only what that chart overrides. `synced()` in
  `src/core/synced.ts` keeps a value on the device and, when signed in, in prefs.
  Open the dialog with `openSettings(section)`.
- **Alerts** (`src/alerts/`): rules in `logic.ts`, live watching in `engine.ts`.
  They are checked in the browser while the app is open, by one tab at a time.
  Price levels reached while it was closed are found in candles on return.
- **Paper trading** (`src/paper/`): no order ever leaves the app. `logic.ts` and
  `algos.ts` are pure and tested. The list of entries (fills, funding, changed
  levels) is the only record: balance and positions are worked out from it with
  `apply`, so two devices merge by entry id. `engine.ts` watches live prices in
  one tab at a time (Web Lock) and first replays the candles missed while the
  app was closed. Inside one candle the worse outcome is assumed: a stop comes
  before a target. Algos read closed candles and trade at the next open, both
  live and in `backtest`. Prefs: `paper`, `paper:algos`, `paper:settings`.
  Panels are `src/panels/paper` and `src/panels/algos`; gate `paper-trading`.
  `ChartTrading.tsx` trades on a chart: the lines are chart overlays, their
  labels are HTML placed on them.
- **Docks** (`src/core/docks.ts`, `src/shell/Dock.tsx`): a panel with
  `dock: "bottom" | "side"` in its definition opens there through `openPanel`,
  and gets `dock` in its props. `{ window: true }` still opens a window. On a
  phone the side dock is a window. Kept on the device as `terra:docks:v1`.
- **Logos**: `scripts/fetch-logos.mjs` fills `public/logos/assets` and
  `catalog/logos.json`. Run it when venues list new assets, then raise
  `CATALOG_VERSION`. `AssetLogo` shows a letter badge when there is none.
- **Design**: use tokens from `app/globals.css` (`bg-surface`, `border-line`,
  `text-muted`, `text-up`, `text-down`, `text-terra` ...). Numbers use `.num`
  (tabular). No new fonts. Labels are
  sentence case. `.sheet` is the menu and dialog surface, `.btn-primary` the one
  main action. Thermal
  colours are for the brand only: logo, loading screens, icons and landing page.
  After changing the logo in `src/shell/brand.ts`, run `scripts/brand-images.mjs`.

## Data sources

| Data | Source |
|---|---|
| Perp/futures instruments, klines, OI, funding | Binance USDM, Bybit linear, OKX swap/futures via Siebly SDKs; Deribit public API |
| Live candles / trades / tickers | venue WebSockets from the browser (`src/data/live/`) |
| Options chains, Greeks, IV, OI | **Deribit** (`get_book_summary_by_currency`, `ticker`), **Bybit** `getTickers({category:'option'})` (Siebly), **OKX** `opt-summary` (Siebly), **Binance** `eapi/v1/mark` (REST) |
| Options history (backfill) | Deribit `get_volatility_index_data` (DVOL), `get_tradingview_chart_data` per option, `get_last_trades_by_currency_and_time` (flow); Bybit `getPublicTradingHistory` (flow and option OHLC from recorded prints: every traded contract's last 1,000 at server start, then a base-wide poll every 2 min) and `getHistoricalVolatility`; our own SQLite snapshots of chain-level metrics (ATM IV, skew, GEX, P/C) taken on a schedule so they have history |

## Workstreams

| Stream | Owns |
|---|---|
| core (master) | `src/core`, `src/shell`, `app/layout.tsx`, `app/globals.css`, merges |
| charting | `src/panels/chart/**`, `src/charting/**` (drawing toolbar, indicator library, custom crypto indicators), `app/api/backfill/{oi,funding,...}` |
| options | `src/panels/options-*/**`, `src/options/**` (math, normalisers), `src/server/options/**`, `app/api/options/**` |
| auth | `src/auth/**`, `app/api/auth/**`, `app/api/workspaces/**`, `app/api/user/**`, `proxy.ts`, `app/(auth)/**`, `src/shell/SignInDialog.tsx`, `src/shell/AccountMenu.tsx` |
| paper | `src/paper/**`, `src/panels/{paper,algos}/**` |
| markets | `src/panels/{market-watch,funding,basis,...}/**`, `src/server/venues/**`, `src/data/live/**`, `app/api/markets/**` |

Shared files you may touch with small, additive edits only: `src/panels/index.ts`
(one import line), `src/core/types.ts` (add, never rename), `package.json`.
