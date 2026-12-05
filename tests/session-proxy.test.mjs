import { test } from "node:test";
import assert from "node:assert/strict";
import { createExpenseHandler } from "../server/expense-handler.js";
import { backend, verifiedAccount } from "./helpers/backend.mjs";

function fixture() {
  const app = backend();
  verifiedAccount(app);
  const sent = [];
  let offline = false;
  const handler = createExpenseHandler({
    getEnv: () => ({ VERCEL: "1", VITE_GOOGLE_SCRIPT_URL: "https://script.google.com/macros/s/test/exec", VITE_API_TOKEN: app.token }),
    now: () => app.context.Date.now(),
    fetchImpl: async (_, options) => {
      if (offline) throw new Error("Offline");
      const payload = JSON.parse(options.body); sent.push(payload);
      return { ok: true, json: async () => app.post(payload) };
    }
  });
  async function request(body, { cookie, method = "POST", headers = {}, url = "/api/expense?action=session" } = {}) {
    const response = { headers: {}, setHeader(key, value) { this.headers[key.toLowerCase()] = value; }, end(raw) { this.data = JSON.parse(raw); } };
    await handler({ method, url, body, headers: { host: "expenses.example.com", origin: "https://expenses.example.com", "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers } }, response);
    return response;
  }
  return { app, request, sent, offline: value => { offline = value; } };
}
const login = (f, rememberMe = true) => f.request({ action: "login", email: "test@example.com", password: "test-password-strong", rememberMe });
const cookieOf = response => response.headers["set-cookie"].split(";")[0];

test("refresh through cookie proxy reads category additions and removals from the sheet", async () => {
  const f = fixture(), cookie = cookieOf(await login(f));
  const read = async () => {
    const response = await f.request({ action: "list" }, { cookie });
    assert.equal(response.statusCode, 200);
    assert.match(response.headers["cache-control"], /no-store/);
    return response.data.result;
  };
  const before = await read();
  const sheet = f.app.sheets.get("Categories");
  sheet.appendRow(["expense", "Đổ xăng"]);
  sheet.appendRow(["income", "Tiết kiệm"]);
  const after = await read();
  assert.equal(after.categories.length, before.categories.length + 2);
  assert.deepEqual(after.categories.slice(-2), [{ type: "expense", name: "Đổ xăng" }, { type: "income", name: "Tiết kiệm" }]);
  assert.deepEqual(after.transactions, []);
  sheet.rows.pop();
  assert.equal((await read()).categories.some(row => row.name === "Tiết kiệm"), false);
});

test("7-day HttpOnly cookie survives new requests; restoration never extends absolute expiry", async () => {
  const f = fixture(), response = await login(f), cookie = cookieOf(response);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["set-cookie"], /^__Host-expense_session=/);
  for (const flag of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=604800"]) assert.ok(response.headers["set-cookie"].includes(flag));
  assert.equal(response.data.result.session, undefined);
  assert.equal(response.data.result.expiresAt - f.app.context.Date.now(), 604800000);
  f.app.advance(6 * 86400000);
  const restored = await f.request(undefined, { method: "GET", cookie });
  assert.equal(restored.data.result.email, "test@example.com");
  assert.equal(restored.data.result.expiresAt, response.data.result.expiresAt);
  assert.equal(restored.headers["set-cookie"], undefined);
  assert.match(restored.headers["cache-control"], /private, no-store/);
  f.app.advance(86400001);
  const expired = await f.request(undefined, { method: "GET", cookie });
  assert.equal(expired.statusCode, 401);
  assert.match(expired.headers["set-cookie"], /Max-Age=0/);
});

test("unchecked remember uses an 8-hour session cookie, valid on reload", async () => {
  const f = fixture(), response = await login(f, false), cookie = cookieOf(response);
  assert.doesNotMatch(response.headers["set-cookie"], /Max-Age|Expires=/);
  assert.equal(response.data.result.expiresAt - f.app.context.Date.now(), 8 * 3600000);
  assert.equal((await f.request(undefined, { method: "GET", cookie })).statusCode, 200);
  f.app.advance(8 * 3600000 + 1);
  assert.equal((await f.request(undefined, { method: "GET", cookie })).statusCode, 401);
});

test("Google sign-in also honors 7 days and never exposes bearer token", async () => {
  const f = fixture();
  f.app.properties.set("GOOGLE_CLIENT_ID", "test-client");
  f.app.context.googleClaims = { aud: "test-client", iss: "https://accounts.google.com", exp: Date.now() / 1000 + 3600, email_verified: "true", sub: "google-sub", email: "demo@gmail.com" };
  const response = await f.request({ action: "googleLogin", credential: "google-token", rememberMe: true });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["set-cookie"], /Max-Age=604800/);
  assert.equal(response.data.result.email, "demo@gmail.com");
  assert.equal(response.data.result.session, undefined);
});

test("rejects cross-site, missing Origin, non-JSON and destructive GET before upstream", async () => {
  const f = fixture();
  for (const headers of [{ origin: "https://evil.example" }, { origin: undefined }, { "sec-fetch-site": "cross-site" }, { "content-type": "text/plain" }]) {
    assert.ok((await f.request({ action: "login" }, { headers })).statusCode >= 400);
  }
  assert.equal((await f.request(undefined, { method: "GET", url: "/api/expense?action=delete" })).statusCode, 405);
  assert.equal(f.sent.length, 0);
});

test("cookie is authoritative; client-supplied session/token ignored, duplicates denied", async () => {
  const f = fixture(), response = await login(f), cookie = cookieOf(response);
  assert.equal((await f.request({ action: "list", session: "forged" })).statusCode, 401);
  assert.equal((await f.request({ action: "list", session: "forged", token: "forged" }, { cookie })).statusCode, 200);
  assert.equal(f.sent.at(-1).session, cookie.split("=")[1]);
  assert.equal(f.sent.at(-1).token, f.app.token);
  assert.equal((await f.request(undefined, { method: "GET", cookie: cookie + "; " + cookie })).statusCode, 401);
});

test("logout revokes remembered sessions; offline logout preserves cookie for retry", async () => {
  const f = fixture(), cookie = cookieOf(await login(f));
  f.offline(true);
  const failed = await f.request({ action: "logout" }, { cookie });
  assert.equal(failed.statusCode, 503);
  assert.equal(failed.headers["set-cookie"], undefined);
  f.offline(false);
  const response = await f.request({ action: "logout" }, { cookie });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["set-cookie"], /Max-Age=0/);
  assert.equal((await f.request(undefined, { method: "GET", cookie })).statusCode, 401);
  assert.equal((await f.request({ action: "logout" }, { cookie })).statusCode, 200);
});

test("password reset revokes remembered cookies on other devices", async () => {
  const f = fixture(), cookie = cookieOf(await login(f));
  f.app.advance(61000);
  assert.equal((await f.request({ action: "forgotPassword", email: "test@example.com" })).statusCode, 200);
  const resetToken = f.app.mail.at(-1).body.match(/#reset=([\w-]+)/)[1];
  const reset = await f.request({ action: "resetPassword", resetToken, password: "new-password-strong" });
  assert.equal(reset.statusCode, 200);
  assert.match(reset.headers["set-cookie"], /Max-Age=0/);
  assert.equal((await f.request(undefined, { method: "GET", cookie })).statusCode, 401);
});
