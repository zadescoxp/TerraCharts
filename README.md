# TerraCharts

Open-source terminal for crypto futures, perpetuals and options: charts with
drawing tools and indicators, option chains, Greeks, volatility surfaces and
dealer positioning, in resizable tabbed windows with ⌘K search.

```bash
npm install
npm run dev   # http://localhost:3300, the terminal is at /terminal
```

It runs without any keys. Copy `.env.example` to `.env.local` to set up sign-in.

## Sign-in with Kinde

1. In [Kinde](https://kinde.com), choose **Add application**, then **Back-end web**.
2. On its Details page, set the allowed callback URL to
   `http://localhost:3300/api/auth/kinde_callback` and the allowed logout
   redirect URL to `http://localhost:3300`.
3. Put the domain, client ID and client secret in `.env.local` as shown in
   `.env.example`, then restart.

For a deployed site, use its https address in place of `http://localhost:3300`.
Without these values, built-in email accounts are used.

## Running it for others

- Use one long-running Node server with a persistent disk. Collectors, the
  request cache and SQLite all live in that process.
- Point an uptime monitor at `/api/health`.
- Run `node scripts/backup-db.mjs` daily and copy the result off the machine.

See [ARCHITECTURE.md](ARCHITECTURE.md). Market data via [Siebly](https://siebly.io)'s
exchange SDKs and Deribit's public API.
