import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
function api(responses) {
  const calls = [], storage = new Map([["expense_session_v3", "old-token"]]);
  const context = vm.createContext({
    localStorage: { removeItem: key => storage.delete(key) },
    fetch: async (url, options) => {
      calls.push({ url, ...options, payload: options.body && JSON.parse(options.body) });
      const data = responses.shift();
      if (data instanceof Error) throw data;
      return { ok: data.ok, json: async () => data };
    }
  });
  vm.runInContext(readFileSync(new URL("../src/lib/api.js", import.meta.url), "utf8").replaceAll("export ", ""), context);
  return { context, calls, storage };
}
const metadata = () => ({ email: "demo@example.com", expiresAt: Date.now() + 604800000 });
const ok = result => ({ ok: true, result });

test("dashboard refresh fetches current transactions and sheet categories without caching", async () => {
  const first = { transactions: [], categories: [{ type: "expense", name: "Đổ xăng" }] };
  const updated = { transactions: [], categories: [...first.categories, { type: "income", name: "Tiết kiệm" }] };
  const app = api([ok(first), ok(updated), ok({ transactions: [] })]);
  assert.deepEqual(JSON.parse(JSON.stringify(await app.context.getDashboardData())), first);
  assert.deepEqual(JSON.parse(JSON.stringify(await app.context.getDashboardData())), updated);
  assert.equal(app.calls[1].payload.action, "list");
  assert.equal(app.calls[1].cache, "no-store");
  await assert.rejects(app.context.getDashboardData(), /Apps Script/);
});
test("reload restores metadata with cookies; concurrent restoration is deduplicated", async () => {
  const app = api([ok(metadata())]);
  await Promise.all([app.context.restoreSession(), app.context.restoreSession()]);
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].method, "GET");
  assert.equal(app.calls[0].url, "/api/expense?action=session");
  assert.equal(app.calls[0].credentials, "same-origin");
  assert.equal(app.context.getSession().email, "demo@example.com");
  assert.equal(app.context.getSession().session, undefined);
  assert.equal(app.storage.size, 0);
});
test("password and Google login send remember preference in same-origin JSON POST", async () => {
  const app = api([ok(metadata()), ok(metadata())]);
  await app.context.login("demo@example.com", "password", true);
  await app.context.loginWithGoogle("google-credential", true);
  for (const call of app.calls) {
    assert.equal(call.url, "/api/expense");
    assert.equal(call.method, "POST");
    assert.equal(call.payload.rememberMe, true);
    assert.equal(call.payload.session, undefined);
    assert.equal(call.cache, "no-store");
  }
  assert.equal(app.calls[0].payload.password, "password");
  assert.equal(app.calls[1].payload.credential, "google-credential");
});
test("save receives completed write without receipt polling or list download", async () => {
  const app = api([ok({ id: "saved", amount: 25000 })]);
  assert.equal((await app.context.addTransaction({ amount: 25000 })).id, "saved");
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].payload.action, "create");
});
test("offline restoration permits retry; invalid session returns logged out", async () => {
  const app = api([new Error("Offline"), ok(metadata()), { ok: false, code: "UNAUTH", error: "Expired" }]);
  await assert.rejects(app.context.restoreSession(), /Offline/);
  assert.equal((await app.context.restoreSession()).email, "demo@example.com");
  assert.equal(await app.context.restoreSession(), null);
  assert.equal(app.context.getSession(), null);
});
test("logout preserves metadata on network failure and clears after server revocation", async () => {
  const app = api([ok(metadata()), new Error("Offline"), ok({})]);
  await app.context.login("demo@example.com", "password");
  await assert.rejects(app.context.logout(), /Offline/);
  assert.ok(app.context.getSession());
  await app.context.logout();
  assert.equal(app.context.getSession(), null);
});
test("registration creates no session; verification/reset clear existing metadata", async () => {
  const app = api([ok({}), ok(metadata()), ok({}), ok(metadata()), ok({})]);
  await app.context.register("demo@example.com", "must-not-send");
  assert.equal(app.calls[0].payload.password, undefined);
  assert.equal(app.context.getSession(), null);
  await app.context.login("demo@example.com", "password");
  await app.context.verifyEmail("verify-token", "new-password");
  assert.equal(app.context.getSession(), null);
  await app.context.login("demo@example.com", "password");
  await app.context.resetPassword("reset-token", "new-password");
  assert.equal(app.context.getSession(), null);
});
