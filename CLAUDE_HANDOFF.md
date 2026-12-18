# TerraCharts handoff for Claude Code · 18 December 2026

Continue on main. Start with git status, git log --first-parent and AGENTS.md. Read the relevant installed Next guides before code changes. The prior Claude worktrees remain intact, including local launch settings. All four feature branches are already integrated. Do not merge them again.

## What landed

- Auth was already on main at 3158a70. Markets merged in fc701b9, charting in b594a6a and options in 7483d07. Subsequent commits fix integration issues. Keep changes small and commit files individually as requested.
- Run npm install and npm run dev. The terminal uses port 3300, Host Grotesk and a blue accent. Leave NEXT_PUBLIC_AUTH_GATES off during testing. Set it to on and rebuild when the user wants the limits restored. Account-backed data still requires a session. Interactive sign-in keeps the existing workspace and offers to load the synced layout.
- Search loads seven venue catalogs independently. The default layout opens chart, Market Watch and options chain. Cmd/Ctrl K opens search. Local workspace persistence now includes linked symbols and options bases. The chart library has 44 catalog entries and 31 drawing tools.
- Chart history repairs gaps, merges short pages, and rolls unsupported periods up from native bars. Deribit 4h uses 2h bars and weekly sessions start Monday at 08:00 UTC. Non-native live periods refresh from server candles every 10 seconds. Heikin Ashi pages overlap by 52 bars for warmup. Market OI uses oi-usd keys, while chart OI uses chart:oi and displays venue units.
- The existing provider is Siebly. Bybit and OKX options use its SDKs. Deribit and Binance options use direct public APIs. OKX contract price history now works alongside Deribit and Binance. The chain adapts to pane width and sends the quoted venue and price to the linked strategy tab. Buy and Sell add simulated legs only.
- instrumentation.ts starts both snapshot loops at Node startup. Keep one long-running Node process with persistent, backed-up SQLite storage. TERRACHARTS_DATA_DIR defaults to ./data. The same database holds accounts, layouts, preferences and market history. Do not clear it to refresh a cache. Separate worktrees have separate databases. No private data was copied between them.
- For production set a private random BETTER_AUTH_SECRET and the correct BETTER_AUTH_URL. See .env.example. Signed-in drawings and watchlists use account-scoped local storage and the preferences API. X-Terra-User rejects stale background requests after account changes.

## Verification

npm run lint, npm run typecheck, npm test (48 passing across 8 files), npm run build. Chrome checks used disposable profiles. An isolated production test used a temporary database and random auth secret.

- Live BTC chain from all four venues, both sides fit at 610 and 1201 px. Buy followed by Sell produced quantities +1 and -1 in one strategy. OKX returned 120 hourly option candles.
- BTCUSDT returned two non-overlapping pages of 5000 hourly bars. Bybit NVDAUSDT search, candles and guest layout reload passed. Deribit 4h and weekly plus Gate 3m returned correctly spaced bars.
- Guest RSI + EMA, OI and funding requests, Heikin Ashi, log and percent scales, PNG export, timezone control, four-chart grid. Long and short positions, measure, anchored VWAP, text, callout and brush persisted locally. Exercised magnet, lock, hide and comparison.
- Email signup, watchlist persistence after reload, drawing preference write and rejection of mismatched user requests passed. GitHub and Google OAuth were not tested.

## Next work

1. Preserve history across deployments. Risk reversal, butterfly, GEX and put/call history build from five-minute snapshots while the process runs. No earlier values were synthesized. Binance OI and long/short history have a limited upstream window. Liquidation history remains unavailable. Validate history coverage and missing venue indicators before presenting analytics as complete.
2. Option flow is Deribit only. Bybit per-contract OHLC remains unavailable in this integration. Strategy presets saved through the builder are browser-local. Test all expiries, payoff presets and venue failure states.
3. Test OAuth with configured keys and the gates-on build separately. Drawing sync refreshes on account or instrument changes. Offline edits can be superseded by server values on reload. Add conflict handling and durable retry before promising offline sync.
4. Turn the manual browser checks into repeatable end-to-end tests. Check every remaining indicator and drawing, chart scrolling across multiple Heikin Ashi page boundaries and real feed reconnects. No production deployment was performed.
