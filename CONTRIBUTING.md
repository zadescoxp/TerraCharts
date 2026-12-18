# Contributing to TerraCharts

Thank you for helping. Small, focused changes are the easiest to review and the quickest to merge.

## Before you start

- **Bug?** Open an issue with the steps, what you expected, and what happened.
- **Small fix?** Send a pull request.
- **New window, exchange, dependency or large change?** Open an issue first, so nobody builds
  something that will not be merged.
- **Security problem?** Do not open an issue. See [SECURITY.md](SECURITY.md).

## Set up

You need Node.js 22.18 or later, and Google Chrome for the browser tests.

```bash
npm install
npm run dev
```

The app runs at http://localhost:3300 without any keys. Read [ARCHITECTURE.md](ARCHITECTURE.md) for
where things live and how windows, commands and saved data work.

## What we look for

- **Real data only.** Never invent or fill in numbers. Missing data is shown as missing.
- **Public data only.** No exchange keys, no order placement, and respect each exchange's limits.
- **Tested formulas.** A change to Greeks, payoffs, volatility or indicators needs a unit test with
  values you can check by hand or against a named source.
- **Plain words.** Short, clear text that a newcomer understands.
- **Calm design.** Blue is the accent colour. Red and green mean price only. The thermal colours are
  for the logo and the landing page.
- **Phones too.** Check your change at 360 pixels wide.
- **Few dependencies.** Say why a new one is needed, and check that its license allows it.
- **Privacy.** Anything that stores, sends or tracks new data must say so in the pull request, and
  the privacy policy must be updated with it.

## Before you open a pull request

```bash
npm run typecheck && npm run lint && npm test
```

If you changed what people see, also run the browser tests while `npm run dev` is running. They use
live exchange data, so a failure can come from a slow exchange: run it again before you dig in.

```bash
npm run test:browser
```

Then:

1. Branch from `main` and keep one change per pull request.
2. Write commit messages that say what changes, such as "Show the delete button on phones".
3. Say what you changed, why, and how you tested it. Add a screenshot for visible changes.
4. Never commit `.env` files, keys, databases or personal data.

You may use AI tools. You are responsible for what you send: read it, understand it and test it.

## Review

A maintainer reviews every pull request and may ask for changes or say no, with a reason.
Maintainers decide what is merged and released.

## Be decent

Be kind and assume good intent. Discuss the work, not the person. Harassment, insults and spam are
removed, and people who keep at it are blocked. Report problems to info@kadeandco.xyz.

## License

TerraCharts is under the [Apache License 2.0](LICENSE). By contributing, you agree that your work is
under the same license, and you confirm that you have the right to share it.

## Releases

Versions follow [semantic versioning](https://semver.org): fixes raise the last number, new features
the middle one, and changes that break saved data or self-hosted setups the first. Each release is
listed in [CHANGELOG.md](CHANGELOG.md).
