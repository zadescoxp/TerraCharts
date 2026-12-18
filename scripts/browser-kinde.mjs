// Kinde sign-up, saved data, token refresh, rejected tokens and sign-out, against a stand-in
// Kinde server that signs real RS256 tokens. Needs a build; starts its own app with a temporary database.
//   npm run build && node scripts/browser-kinde.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createSign, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const APP = "http://localhost:3398", ISSUER = "http://localhost:3397";
const CLIENT = "test-client", SECRET = randomBytes(24).toString("hex");
const good = generateKeyPairSync("rsa", { modulusLength: 2048 });
const forged = generateKeyPairSync("rsa", { modulusLength: 2048 });
const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
let signer = good, ttl = 3600, refreshes = 0, denyExchange = false, nonce;
const seen = [];

function token(extra) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "RS256", typ: "JWT", kid: "k1" })}.${b64({ iss: ISSUER, sub: "kp_test1", azp: CLIENT, iat: now, exp: now + ttl, jti: randomUUID(), ...extra })}`;
  return `${body}.${createSign("RSA-SHA256").update(body).sign(signer.privateKey, "base64url")}`;
}
const issuer = http.createServer(async (req, res) => {
  const url = new URL(req.url, ISSUER);
  const json = (v, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
  if (url.pathname.startsWith("/.well-known/jwks")) {
    return json({ keys: [{ ...good.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
  }
  if (url.pathname === "/oauth2/auth") {
    seen.push(url.searchParams);
    nonce = url.searchParams.get("nonce") ?? undefined;
    const back = new URL(url.searchParams.get("redirect_uri"));
    back.searchParams.set("code", "c1");
    back.searchParams.set("state", url.searchParams.get("state"));
    res.writeHead(302, { location: back.href });
    return res.end();
  }
  if (url.pathname === "/oauth2/token") {
    let raw = "";
    for await (const c of req) raw += c;
    const form = new URLSearchParams(raw);
    assert.equal(form.get("client_secret"), SECRET);
    if (denyExchange) return json({ error: "invalid_grant" }, 400);
    if (form.get("grant_type") === "refresh_token") { refreshes++; ttl = 3600; }
    return json({
      access_token: token({ aud: [], scp: ["openid"] }),
      id_token: token({ aud: [CLIENT], nonce, email: "ada@example.test", given_name: "Ada", family_name: "Test" }),
      refresh_token: randomUUID(), expires_in: ttl, token_type: "bearer", scope: "openid profile email offline",
    });
  }
  if (url.pathname === "/logout") {
    res.writeHead(302, { location: url.searchParams.get("redirect") ?? APP });
    return res.end();
  }
  json({ error: "not found" }, 404);
});
await new Promise((r) => issuer.listen(3397, r));

const data = fs.mkdtempSync(path.join(os.tmpdir(), "terra-kinde-"));
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", "3398"], {
  env: {
    ...process.env, TERRACHARTS_DATA_DIR: data, BETTER_AUTH_SECRET: "", KINDE_ISSUER_URL: ISSUER, KINDE_CLIENT_ID: CLIENT,
    KINDE_CLIENT_SECRET: SECRET, KINDE_SITE_URL: APP, KINDE_POST_LOGIN_REDIRECT_URL: APP, KINDE_POST_LOGOUT_REDIRECT_URL: APP,
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const s of [app.stdout, app.stderr]) s.on("data", (d) => (log += d));
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (let i = 0; ; i++) {
    if (app.exitCode !== null || i > 120) throw new Error("App did not start");
    if (await fetch(`${APP}/api/auth/providers`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  // Production cookies are Secure. Chrome accepts them on localhost.
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const session = () => page.evaluate(() => fetch("/api/auth/get-session").then((r) => r.json()));
  const signIn = page.getByRole("banner").getByRole("button", { name: "Sign in", exact: true }); // the dialog has one too
  const dialog = page.getByRole("dialog", { name: /TerraCharts/ });

  await page.goto(`${APP}/terminal`);
  await signIn.click();
  await dialog.getByRole("button", { name: "Create account", exact: true }).click();
  await page.getByRole("button", { name: "Ada Test" }).waitFor({ timeout: 30_000 });
  assert.equal(page.url(), `${APP}/terminal`);
  assert.equal((await session()).user.id, "kp_test1");
  console.log("PASS sign-up through Kinde and back");

  const put = await page.evaluate(() => fetch("/api/user/prefs/test.key", { method: "PUT", headers: { "content-type": "application/json" }, body: '{"value":[1]}' }).then((r) => r.status));
  assert.equal(put, 200);
  assert.equal((await fetch(`${APP}/api/user/prefs/test.key`)).status, 401);
  console.log("PASS data saves to the account and is closed to others");

  // A caller cannot choose where sign-in ends.
  const before = seen.length;
  await page.goto(`${APP}/api/auth/login?post_login_redirect_url=https://example.com/&redirect_uri=https://example.com/`);
  await page.getByRole("button", { name: "Ada Test" }).waitFor({ timeout: 30_000 });
  assert.equal(new URL(page.url()).origin, APP);
  assert.equal(new URL(seen[before].get("redirect_uri")).origin, APP);
  console.log("PASS foreign return addresses are ignored");

  // Start signed in with tokens inside the 20 s refresh margin.
  ttl = 15;
  await page.goto(`${APP}/api/auth/login`);
  await page.getByRole("button", { name: "Ada Test" }).waitFor({ timeout: 30_000 });
  assert(refreshes > 0);
  const saved = await page.evaluate(() => fetch("/api/user/prefs/test.key").then((r) => r.json()));
  assert.deepEqual(saved.value, [1]);
  console.log("PASS expiring session refreshes and keeps its data");

  await page.getByRole("button", { name: "Ada Test" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(`${APP}/`, { timeout: 30_000 }); // the landing page
  await page.goto(`${APP}/terminal`);
  await signIn.waitFor({ timeout: 30_000 });
  assert.equal(await session(), null);
  console.log("PASS sign-out");

  signer = forged;
  await page.goto(`${APP}/api/auth/login`);
  await signIn.waitFor({ timeout: 30_000 });
  assert.equal(await session(), null);
  console.log("PASS tokens signed by someone else are rejected");

  signer = good;
  denyExchange = true;
  await page.goto(`${APP}/api/auth/login`);
  await dialog.getByText("Sign-in did not finish. Try again.").waitFor({ timeout: 30_000 });
  assert.equal(new URL(page.url()).search, "");
  console.log("PASS a failed sign-in returns to the terminal with a message");

  for (const p of ["setup", "health", "sign-up/email"]) assert.equal((await fetch(`${APP}/api/auth/${p}`)).status, 404);
  assert(!log.includes(SECRET), "client secret in the server log");
  assert.deepEqual(errors, []);
} catch (e) {
  console.error(log.slice(-3000));
  throw e;
} finally {
  await browser.close();
  app.kill();
  issuer.close();
  issuer.closeAllConnections();
  fs.rmSync(data, { recursive: true, force: true });
}
