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

`deploy/` has a setup for a small Ubuntu server (1 GB of memory is enough) with
Node 22 in `/usr/local`, Caddy, a `terracharts` system user, and settings in
`/etc/terracharts/env`. It runs the app as a service behind HTTPS, limits
requests per visitor and backs up daily. Publish the committed code with
`SERVER=user@host SITE=https://example.com deploy/deploy.sh`. Use a region the
exchanges accept (settings can be kept in `deploy/.env`): Binance and Bybit refuse US servers.

See [ARCHITECTURE.md](ARCHITECTURE.md). Market data via [Siebly](https://siebly.io)'s
exchange SDKs and Deribit's public API.

## License

[Apache 2.0](LICENSE). Exchange and token logos belong to their owners.
