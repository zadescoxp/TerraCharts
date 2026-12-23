<h1 align="center">
  <img src="public/icons/192.png" width="88" alt=""><br>
  TerraCharts
</h1>

<p align="center">
  An open source terminal for crypto futures, perpetuals and options.<br>
  Seven exchanges on one screen, live in your browser.
</p>

<p align="center">
  <a href="https://terracharts.kadeandco.xyz"><b>Open the terminal</b></a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="https://github.com/zadescoxp/TerraCharts/releases/download/v1.0.0/TerraCharts-launch.mp4"><img src="docs/images/demo.webp" alt="Changing the chart layout, testing a strategy and turning the volatility surface"></a><br>
  <a href="https://github.com/zadescoxp/TerraCharts/releases/download/v1.0.0/TerraCharts-launch.mp4">Watch the full video</a> (1:32, 31 MB)
</p>

## What it does

Open the windows you need and arrange them on one screen.

![A chart, option chain, volatility surface, dealer gamma and watchlist side by side](docs/images/workspace.webp)

### Build an option strategy

Pick a preset such as a straddle, butterfly or iron condor, or add legs one by one.
See the profit and loss, breakevens and Greeks, then move volatility and time to test it.

![An iron condor with its payoff, breakevens and legs](docs/images/strategy.webp)

### Read the options market

| Option chain from four exchanges | Volatility in 3D |
|---|---|
| ![Calls and puts by strike, with Greeks](docs/images/option-chain.webp) | ![Implied volatility by strike and expiry](docs/images/volatility-surface.webp) |
| **Dealer gamma, and where it flips** | **Large option trades as they print** |
| ![Gamma at every strike](docs/images/dealer-gamma.webp) | ![A live list of option trades](docs/images/options-flow.webp) |

There are also windows for the volatility smile, skew, term structure and open interest by strike.

### Chart and compare

| Charts with 45 indicators and drawing tools | Funding on every exchange |
|---|---|
| ![A Bitcoin chart with a pencil drawing](docs/images/chart.webp) | ![Funding rates in one table](docs/images/funding.webp) |

Plus a screener, open interest, basis, watchlists, price alerts and stock perpetuals such as NVDA and TSLA.

### Practise with paper trading

Trade with a practice balance at live prices, using market, limit and stop orders, stop losses, take
profits and leverage. Buy and sell on the chart, drag orders and stops to a new price, and keep your
positions in a panel under it. Build an algo from rules such as “buy when the 21 average crosses above the 55”,
test it on past candles, then let it trade on paper. Fees, slippage, maintenance margin and funding are
yours to set.

### Use it on a phone

<p align="center"><img src="docs/images/phone.webp" width="640" alt="The chart, watchlist and option chain on a phone"></p>

## Where the data comes from

| | Binance | Bybit | OKX | Deribit | Hyperliquid | Bitget | Gate |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Futures and perpetuals | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Options | ✓ | ✓ | ✓ | ✓ | | | |

Only public market data is used. TerraCharts never asks for exchange keys and cannot place real trades.
Live option trades cover Deribit and Bybit.

## Run your own copy

You need [Node.js](https://nodejs.org) 22.18 or later.

```bash
git clone https://github.com/zadescoxp/TerraCharts
cd TerraCharts
npm install
npm run dev
```

Open http://localhost:3300. It works without any keys or settings.

Signed-out visitors get the chart, watchlist and option chain. To open every window without an
account, set `NEXT_PUBLIC_AUTH_GATES=off` in `.env.local` and restart.

<details>
<summary><b>Sign-in with Kinde</b></summary>

Without these settings, built-in email accounts are used.

1. In [Kinde](https://kinde.com), choose **Add application**, then **Back-end web**.
2. On its Details page, set the allowed callback URL to
   `http://localhost:3300/api/auth/kinde_callback` and the allowed logout redirect URL to
   `http://localhost:3300`.
3. Copy `.env.example` to `.env.local`, fill in the domain, client ID and client secret, then restart.

For a deployed site, use its https address in place of `http://localhost:3300`.
</details>

<details>
<summary><b>Put it on a server</b></summary>

- Use one long-running Node server with a persistent disk. Data collection, the request cache and
  SQLite all live in that process.
- Use a region the exchanges accept. Binance and Bybit refuse servers in the US.
- Point an uptime monitor at `/api/health`.
- Run `node scripts/backup-db.mjs` daily and copy the result off the machine.

`deploy/` has a setup for a small Ubuntu server (1 GB of memory is enough) with Node 22 in
`/usr/local`, Caddy, a `terracharts` system user, and settings in `/etc/terracharts/env`. It runs
the app as a service behind HTTPS, limits requests per visitor and backs up daily. Publish the
committed code with:

```bash
SERVER=user@host SITE=https://example.com deploy/deploy.sh
```

Settings can be kept in `deploy/.env`.

The privacy policy and terms in `app/privacy` and `app/terms` describe our site. **Replace them with
your own** before you open a copy to the public.
</details>

## How it is built

Next.js, React and Tailwind, with [KLineChart](https://klinecharts.com) for charts,
[dockview](https://dockview.dev) for windows, SQLite for storage, and
[Siebly](https://siebly.io)'s exchange SDKs plus public exchange APIs for data.
[ARCHITECTURE.md](ARCHITECTURE.md) explains how the parts fit together.

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).
Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## License

[Apache 2.0](LICENSE). The TerraCharts name and logo are not part of it, and exchange and token
logos belong to their owners.

TerraCharts shows market data. It is not financial advice.
