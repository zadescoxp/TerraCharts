# TerraCharts handoff for Claude Code · 18 December 2026

Continue on main. Start with git status, git log --first-parent and AGENTS.md. Read the relevant installed Next guides before code changes. The prior Claude worktrees remain intact, including local launch settings. All four feature branches are already integrated. Do not merge them again.

## What landed

- Auth was already on main at 3158a70. Markets merged in fc701b9, charting in b594a6a and options in 7483d07. Subsequent commits fix integration issues. Keep changes small and commit files individually as requested.
- Run npm install and npm run dev. The terminal uses port 3300, Host Grotesk and a blue accent. Leave NEXT_PUBLIC_AUTH_GATES off during testing. Set it to on and rebuild when the user wants the limits restored. Account-backed data still requires a session. Interactive sign-in keeps the existing workspace and offers to load the synced layout.
- Search loads seven venue catalogs independently. The default layout opens chart, Market Watch and options chain. Cmd/Ctrl K opens search. Local workspace persistence now includes linked symbols and options bases. The chart library has 45 catalog entries and 31 drawing tools.
- Chart history repairs gaps, merges short pages, and rolls unsupported periods up from native bars. Deribit 4h uses 2h bars and weekly sessions start Monday at 08:00 UTC. Non-native live periods refresh from server candles every 10 seconds. Heikin Ashi pages overlap by 52 bars for warmup. Market OI uses oi-usd keys, while chart OI uses chart:oi and displays venue units.
- The existing provider is Siebly. Bybit and OKX options use its SDKs. Deribit and Binance options use direct public APIs. OKX contract price history now works alongside Deribit and Binance. The chain adapts to pane width and sends the quoted venue and price to the linked strategy tab. Buy and Sell add simulated legs only.
- instrumentation.ts starts the snapshot loops, Bybit trade polling and liquidation streams at Node startup. Keep one long-running Node process with persistent, backed-up SQLite storage. TERRACHARTS_DATA_DIR defaults to ./data. The same database holds accounts, layouts, preferences and market history. Do not clear it to refresh a cache. Separate worktrees have separate databases. No private data was copied between them.
- For production set a private random BETTER_AUTH_SECRET and the correct BETTER_AUTH_URL. See .env.example. Signed-in drawings and watchlists use account-scoped local storage and the preferences API. X-Terra-User rejects stale background requests after account changes.

## Bybit options and liquidations

- In the option chain, click a contract, then a venue name in the detail table to switch its history. Alt-click the Bybit chip to isolate Bybit. Coverage is marked partial. The [recent trades endpoint](https://bybit-exchange.github.io/docs/v5/market/recent-trade) supplies up to 1,000 trades per request without a historical cursor. SQLite table bybit_option_trade deduplicates execution IDs. The server polls active bases every two minutes and fills by contract on demand. Only observed prints contribute to OHLC and volume. Quiet periods, outages and high turnover can leave gaps.
- Search for Liquidations in Indicators. Long liquidation notionals plot below zero, shorts above. The API returns positive USD amounts on both sides. Try /api/backfill/liquidations?instrument=gate:perp:BTC_USDT&res=1h&limit=1000. The response includes coverage method, partial and stale flags or unsupported. Data stays on the selected venue. Missing bars are unknown.
- Gate USDT perpetuals use historical contract statistics from 5m upward. OKX linear swaps use recent filled liquidation orders and contract multipliers, capped at six pages per API call. These datasets are read on demand. Bybit linear perps use [allLiquidation](https://bybit-exchange.github.io/docs/v5/websocket/public/all-liquidation) with bankruptcy prices. Binance uses sampled forced orders with executed quantity and average price. Both streams persist observed events only while connected. An empty chart can mean no events recorded for that market yet. There is no pre-start Bybit or Binance archive in this build.
- Both native and Dockview scrollbars are hidden throughout the terminal. Keep horizontal and vertical overflow scrolling enabled. Price notes now render formatted prices.

## Verification

npm run lint, npm run typecheck, npm test (53 passing across 10 files), npm run build. Chrome checks used disposable profiles. An isolated production test used a temporary database and random auth secret.

- With npm run dev running, run npm run test:browser using Google Chrome and Node 22.18 or later. TERRA_URL defaults to http://127.0.0.1:3300. The tests use live public feeds, the default guest layout and a development-only chart event. Expect a Node module type warning from the drawing catalog import.
- All 45 indicator entries passed in Chrome, including computed figures, a moving average reference check, VPVR paint, anchored VWAP and Gate liquidation values. This checks rendering and data availability, not every formula against independent benchmarks. All 31 drawing tools passed creation and persistence checks, plus toolbar toggles, reload, clear, undo and redo. The terminal test found zero visible scrollbar tracks and confirmed movement on both axes.
- A Bybit BTC option returned 188 trades across 24 hourly bars in the browser. Gate returned 1,000 hourly liquidation observations, OKX returned seven populated hours in a recent 24-hour window, and both stream venues recorded events in SQLite. Counts vary with time and activity.
- Live BTC chain from all four venues, both sides fit at 610 and 1201 px. Buy followed by Sell produced quantities +1 and -1 in one strategy. OKX returned 120 hourly option candles.
- BTCUSDT returned two non-overlapping pages of 5000 hourly bars. Bybit NVDAUSDT search, candles and guest layout reload passed. Deribit 4h and weekly plus Gate 3m returned correctly spaced bars.
- Guest RSI + EMA, OI and funding requests, Heikin Ashi, log and percent scales, PNG export, timezone control, four-chart grid. Long and short positions, measure, anchored VWAP, text, callout and brush persisted locally. Exercised magnet, lock, hide and comparison.
- Email signup, watchlist persistence after reload, drawing preference write and rejection of mismatched user requests passed. GitHub and Google OAuth were not tested.

## Next work

1. Preserve history across deployments. Risk reversal, butterfly, GEX and put/call history build from five-minute snapshots while the process runs. No earlier values were synthesized. Binance OI and long/short history have a limited upstream window. Monitor collector uptime and database growth. Investigate licensed archives for deeper option and liquidation coverage.
2. Option flow is Deribit only. Consider adding observed Bybit trades to the flow view. Strategy presets saved through the builder are browser-local. Test all expiries, payoff presets and venue failure states.
3. Test OAuth with configured keys and the gates-on build separately. Drawing sync refreshes on account or instrument changes. Offline edits can be superseded by server values on reload. Add conflict handling and durable retry before promising offline sync.
4. Extend browser tests to cover chart scrolling across multiple Heikin Ashi page boundaries, formula comparisons, reconnects and multi-device conflict handling. No production deployment was performed.
