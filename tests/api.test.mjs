import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";

function api(receipts) {
  const reads = [], writes = [], delays = [], storage = new Map();
  const context = vm.createContext({
    ENV: { VITE_GOOGLE_SCRIPT_URL: "https://example.com/exec", VITE_API_TOKEN: "test-token" },
    crypto: webcrypto, URL, window: {},
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    setTimeout: (callback, delay) => {
      if (delay < 20000) { delays.push(delay); queueMicrotask(callback); return 0; }
      return setTimeout(callback, delay);
    }, clearTimeout,
    fetch: async (_, options) => { writes.push(JSON.parse(options.body)); return { type: "opaque" }; },
    document: {
      createElement: () => ({ remove() {} }),
      body: { appendChild(script) {
        const params = Object.fromEntries(new URL(script.src).searchParams);
        reads.push(params);
        queueMicrotask(() => context.window[params.callback](receipts.shift() || { ok: true, pending: true }));
      } }
    }
  });
  const source = readFileSync(new URL("../src/lib/api.js", import.meta.url), "utf8")
    .replaceAll("import.meta.env", "ENV").replaceAll("export ", "");
  vm.runInContext(source, context);
  return { context, reads, writes, delays };
}

test("saving uses a write receipt with no list download or artificial delay", async () => {
  const saved = { id: "saved-id", amount: 25000 };
  const app = api([{ ok: true, result: saved }]);
  const result = await app.context.addTransaction({ amount: 25000 });
  assert.equal(result.id, saved.id);
  assert.equal(app.writes.length, 1);
  assert.equal(app.reads.length, 1);
  assert.equal(app.reads[0].action, "receipt");
  assert.equal(app.reads[0].requestId, app.writes[0].requestId);
  assert.deepEqual(app.delays, []);
});

test("pending or server failure never masquerades as a successful save", async () => {
  const pending = api([]);
  await assert.rejects(pending.context.deleteTransaction("id"), /Chưa nhận được xác nhận/);
  const failure = api([{ ok: false, code: "UNAUTH", error: "Session expired" }]);
  await assert.rejects(failure.context.addTransaction({}), error => error.code === "UNAUTH");
  assert.equal(pending.writes.length, 1);
});

test("password and Google credentials travel in POST, never in JSONP URLs", async () => {
  const app = api([{ ok: true, result: { session: "session", email: "demo@example.com" } }]);
  await app.context.login("demo@example.com", "test-password");
  assert.equal(app.writes[0].password, "test-password");
  assert.equal(app.reads[0].password, undefined);
  assert.equal(app.reads[0].email, undefined);
  assert.equal(app.context.getSession().session, "session");
  const google = api([{ ok: true, result: { session: "google-session", email: "demo@gmail.com" } }]);
  await google.context.loginWithGoogle("google-credential");
  assert.equal(google.writes[0].credential, "google-credential");
  assert.equal(google.reads[0].credential, undefined);
  assert.equal(google.context.getSession().session, "google-session");
});
