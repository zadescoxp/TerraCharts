// Paper trading and algos, as a guest with the limits off. Prices are made up here, so every result is exact.
// SHOTS=<folder> also saves screenshots.
import assert from "node:assert/strict";
import { BTC, HOUR, MIN, URL_, command, context, done, fills, market, near, paper, pickBtc, ready, setPrice, unreachable, wave } from "./paper-mocks.mjs";

try {
  const ctx = await context({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name, p = page) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  await page.goto(`${URL_}/terminal`);
  await ready(page);

  // ---- first run
  await command(page, "Open Paper trading");
  const order = page.getByRole("form", { name: "Paper order" });
  await page.getByText("Practise with live prices").waitFor();
  await page.waitForFunction((id) => window.__terraLive && document.querySelector("footer") && fetch("/api/instruments?venue=hyperliquid").then((r) => r.json()).then((l) => l.some((i) => i.id === id)), BTC);
  await page.locator("div.\\@container", { hasText: "Practise with live prices" }).getByRole("button", { name: /binance|Select market/i }).first().click();
  await pickBtc(page);
  await shot("paper-start");
  const start = page.getByLabel("Starting balance in dollars");
  await start.fill("5");
  assert(await page.getByRole("button", { name: "Start paper trading" }).isDisabled());
  await start.fill("10000");
  await page.getByRole("button", { name: "Start paper trading" }).click();
  await order.waitFor();
  console.log("PASS an account starts with the balance chosen");

  // ---- a market order with fee and slippage
  const stat = (label) => page.locator(`span:text-is("${label}") + span`);
  await order.getByLabel("Size", { exact: true }).fill("1000");
  await order.getByText("50,025", { exact: true }).waitFor(); // 50,000 and 0.05%
  // A look at another window keeps the order in view, as typed.
  await page.locator(".dv-tab", { hasText: "Market Watch" }).click();
  await page.waitForTimeout(300);
  assert.equal(await order.getByLabel("Size", { exact: true }).inputValue(), "1000");
  await order.getByRole("button", { name: /^Buy 0.02 BTC/ }).click();
  await order.getByText("Bought 0.02 BTC.").waitFor();
  let [f] = await fills(page);
  near(f.price, 50_025);
  near(f.fee, 0.02 * 50_025 * 0.0005, 1e-9);
  await setPrice(page, 51_000);
  await stat("Open P&L").getByText("+$19.50").waitFor();
  await stat("Account value").getByText("$10,019.00").waitFor(); // 10,000 + 19.50 - 0.50
  await shot("paper-position");
  console.log("PASS a market order pays the fee and slippage set");

  // ---- stop loss
  await page.getByRole("button", { name: "Stop and target for BTC-PERP" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Stop loss").fill("51500");
  await dialog.getByText("The stop loss has to be below the price.").waitFor();
  await dialog.getByLabel("Stop loss").fill("50500");
  await dialog.getByLabel("Take profit").fill("53000");
  await shot("paper-levels");
  await dialog.getByRole("button", { name: "Save" }).click();
  await setPrice(page, 50_600);
  assert.equal((await fills(page)).length, 1);
  await setPrice(page, 50_400);
  await page.getByRole("status", { name: "Paper trades" }).getByText(/Stop loss: sold 0.02/).waitFor();
  await shot("paper-toast");
  [, f] = await fills(page);
  assert.equal(f.why, "stop-loss");
  near(f.price, 50_400 * 0.9995);
  await page.getByText("No open positions").waitFor();
  console.log("PASS a stop closes the position and says so");

  // ---- limit order, then settings
  await setPrice(page, 50_000);
  await order.getByRole("radio", { name: "Limit" }).click();
  await order.getByLabel("Limit price").fill("49000");
  await order.getByLabel("Size", { exact: true }).fill("4900");
  await order.getByRole("button", { name: /^Buy 0.1 BTC/ }).click();
  await order.getByText(/Order placed/).waitFor();
  await page.getByRole("tab", { name: "Orders 1" }).click();
  await page.getByText("Waiting", { exact: true }).waitFor();
  await shot("paper-orders");
  await setPrice(page, 48_990);
  await page.getByText("Filled", { exact: true }).waitFor();
  f = (await fills(page)).at(-1);
  assert.deepEqual([f.price, f.why], [49_000, "limit"]);
  near(f.fee, 4_900 * 0.0002, 1e-9);

  await page.getByRole("button", { name: "Paper trading settings" }).first().click();
  await dialog.getByLabel("Taker fee").fill("0.1");
  await dialog.getByLabel("Taker fee").press("Enter");
  await dialog.getByLabel("Slippage").fill("99");
  await dialog.getByLabel("Slippage").press("Enter");
  assert.equal(await dialog.getByLabel("Slippage").inputValue(), "5"); // kept within its limits
  await dialog.getByLabel("Slippage").fill("0");
  await dialog.getByLabel("Slippage").press("Enter");
  await shot("paper-settings");
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Positions 1" }).click();
  await page.getByRole("button", { name: "Close BTC-PERP" }).click();
  await page.getByText("No open positions").waitFor();
  f = (await fills(page)).at(-1);
  assert.equal(f.price, 48_990);
  near(f.fee, 4_899 * 0.001, 1e-9);
  await page.getByRole("tab", { name: "Results" }).click();
  await page.getByText("Closed trades").waitFor();
  await shot("paper-results");
  console.log("PASS limit orders wait, and new settings apply to the next trade");

  // ---- time away: a dip 3 hours ago reaches a waiting order, and funding is paid since
  const now = Date.now(), at = now - 3 * HOUR;
  market.dip = { at, price: 44_900 };
  await page.goto(`${URL_}/api/health`);
  await page.evaluate(([at, min, id]) => {
    const p = JSON.parse(localStorage.getItem("terra:paper:v1"));
    p.account = { ...p.account, startedAt: at - 9 * 3_600_000 };
    p.ledger = p.ledger.map((e, i) => ({ ...e, time: at - 8 * 3_600_000 + i * min }));
    const t = at - 2 * 3_600_000;
    p.orders = [{ id: "away", instrumentId: id, label: "BTC-PERP", side: 1, type: "limit", price: 45_000, qty: 0.1, leverage: 2, status: "open", createdAt: t, updatedAt: t }];
    localStorage.setItem("terra:paper:v1", JSON.stringify(p));
    localStorage.setItem("terra:paper:seen", String(at - 3_600_000));
  }, [at, MIN, BTC]);
  market.last = 48_000;
  await page.goto(`${URL_}/terminal`);
  await ready(page);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("terra:paper:v1")).ledger.some((e) => e.kind === "funding"), null, { timeout: 30_000 });
  const away = await paper(page);
  f = away.ledger.find((e) => e.id === "away:fill");
  assert.equal(f.price, 45_000);
  assert(Math.abs(f.time - at) < 2 * MIN, "filled at the wrong time");
  const paid = away.ledger.filter((e) => e.kind === "funding");
  assert.equal(paid.length, Math.floor(now / HOUR) - Math.floor(f.time / HOUR), "funding payments");
  near(paid[0].amount, -0.1 * wave(paid[0].time) * 0.0001, 1e-6);
  await page.getByRole("tab", { name: "History" }).click();
  await page.getByText(/^Funding BTC-PERP/).first().waitFor();
  await shot("paper-history");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
  assert.equal(file.suggestedFilename(), "paper-trades.csv");
  console.log("PASS time away is made up from candles, with funding");

  // ---- algos: test, start, trade live
  market.dip = null;
  await command(page, "Build an algo");
  const setup = page.getByRole("form", { name: "Algo setup" });
  await setup.waitFor();
  await setup.getByRole("button", { name: "Test", exact: true }).click();
  await page.getByText(/ on \$10,000.00 · /).waitFor({ timeout: 20_000 });
  assert(Number(await page.locator("dt:text-is('Trades') + dd").innerText()) > 20);
  await shot("algo-test");
  await setup.getByLabel("Start from").selectOption("rsi");
  await page.getByText("Setup changed. Test again.").waitFor();
  await setup.getByLabel("RSI: candles").first().fill("");
  await setup.getByText("RSI: candles must be from 2 to 500.").waitFor();
  assert(await setup.getByRole("button", { name: "Start algo" }).isDisabled());
  // A rule that is always true buys at the next candle.
  await setup.getByRole("button", { name: "Remove rule" }).last().click();
  await setup.getByRole("button", { name: "Remove rule" }).last().click();
  await setup.getByLabel("First value").first().selectOption("price");
  await setup.getByLabel("Comparison").first().selectOption("above");
  await setup.getByLabel("Second value").first().selectOption("number");
  await setup.getByLabel("Number: number").fill("100");
  await setup.getByLabel("Candle length").selectOption("1m");
  await setup.getByLabel("Size unit").selectOption("usd");
  await setup.getByLabel("Size of each trade").fill("480");
  await setup.getByLabel("Stop loss").fill("2");
  await setup.getByLabel("Name").fill("Always long");
  await shot("algo-build");
  await setup.getByRole("button", { name: "Start algo" }).click();
  const card = page.getByRole("region", { name: "Always long" });
  await card.getByText("Running").waitFor();
  await shot("algo-list");

  // ---- meanwhile, a phone and a guest
  const small = await context({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await small.addInitScript((saved) => localStorage.setItem("terra:paper:v1", saved), JSON.stringify(away));
  const phone = await small.newPage();
  phone.on("pageerror", (e) => errors.push(e.message));
  await phone.goto(`${URL_}/terminal`);
  await ready(phone);
  const open = async (name) => {
    await phone.getByRole("button", { name: "More", exact: true }).click();
    await phone.getByRole("dialog", { name: "Windows" }).getByRole("button", { name, exact: true }).click();
  };
  await open("Paper trading");
  for (const tab of ["Order", "Positions 1", "Orders", "History", "Results"]) {
    await phone.getByRole("tab", { name: tab, exact: true }).click();
    await phone.waitForTimeout(250);
    assert.deepEqual(await unreachable(phone), [], tab);
    await shot(`phone-${tab.split(" ")[0].toLowerCase()}`, phone);
  }
  await open("Algos");
  await phone.getByRole("button", { name: "Market", exact: true }).click();
  await pickBtc(phone);
  assert.deepEqual(await unreachable(phone), [], "algos");
  await shot("phone-algos", phone);
  await phone.getByRole("button", { name: "Test", exact: true }).click();
  await phone.getByText(/ on \$10,000.00 · /).waitFor({ timeout: 20_000 });
  await phone.getByText(/ on \$10,000.00 · /).scrollIntoViewIfNeeded();
  assert.deepEqual(await unreachable(phone), [], "test result");
  await shot("phone-test", phone);
  await phone.getByRole("button", { name: "Paper trading settings" }).first().click();
  await phone.getByLabel("Taker fee").waitFor();
  assert.deepEqual(await unreachable(phone), [], "settings");
  await shot("phone-settings", phone);
  await small.close();
  console.log("PASS everything fits a 360px phone");

  const visitor = await context({ viewport: { width: 1280, height: 800 } }, "on");
  const guest = await visitor.newPage();
  await guest.goto(`${URL_}/terminal`);
  await ready(guest);
  await command(guest, "Paper trade this market");
  await guest.getByText("Sign in to practise with paper trades and algos.").waitFor();
  assert.equal(await guest.evaluate(() => localStorage.getItem("terra:paper:v1")), null);
  await visitor.close();
  console.log("PASS guests are asked to sign in");

  // ---- the algo buys at the open of the next candle, and its stop works
  await card.getByText(/^Long/).waitFor({ timeout: 80_000 });
  const algo = (await fills(page)).at(-1);
  assert.deepEqual([algo.price, algo.qty, algo.time % MIN], [48_000, 0.01, 0]);
  near(algo.sl, 48_000 * 0.98);
  await shot("algo-running");
  await card.getByRole("button", { name: "Pause Always long" }).click();
  await setPrice(page, 47_000);
  await card.getByText("1 trade, 0% won").waitFor();
  assert.equal((await fills(page)).at(-1).why, "stop-loss");
  await page.waitForTimeout(2_500);
  const count = (await fills(page)).length;
  await card.getByRole("button", { name: "Delete Always long" }).click();
  await card.getByRole("button", { name: "Delete", exact: true }).click();
  await card.waitFor({ state: "detached" });
  assert.equal((await fills(page)).length, count);
  console.log("PASS an algo trades live, and its stop still works when paused");

  // ---- start over
  await page.getByRole("button", { name: "Paper trading settings" }).first().click();
  await dialog.getByLabel("Starting balance").fill("2500");
  await dialog.getByRole("button", { name: "Reset…" }).click();
  await dialog.getByRole("button", { name: "Start over" }).click();
  await page.waitForTimeout(300);
  const reset = await paper(page);
  assert.deepEqual([reset.account.start, reset.ledger.length], [2500, 0]);
  console.log("PASS starting over clears the trades");
  assert.deepEqual(errors, []);
} finally {
  await done();
}
