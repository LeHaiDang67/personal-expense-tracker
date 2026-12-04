import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { backend, verifiedAccount } from "./helpers/backend.mjs";

const tx = fields => ({ clientId: randomUUID(), date: "2026-12-04", type: "expense", amount: 10000, category: "Ăn uống", note: "Bữa sáng", ...fields });
const link = (app, purpose) => app.mail.at(-1).body.match(new RegExp("#" + purpose + "=([\\w-]+)"))[1];
const google = (app, email, sub = "owner-sub", overrides = {}) => {
  app.properties.set("GOOGLE_CLIENT_ID", "test-client");
  app.context.googleClaims = { aud: "test-client", iss: "https://accounts.google.com", exp: Date.now() / 1000 + 3600, email_verified: "true", sub, email, ...overrides };
  return app.post({ action: "googleLogin", credential: "mock-id-token" });
};

test("direct API rejects formulas in notes, categories and email before any write", () => {
  const app = backend(), user = verifiedAccount(app);
  const malicious = ["=Users!B2", " =Transactions!F2", "\t=1+1", "\u200b=1+1", "\n=IMPORTXML(\"https://example.com\",\"x\")"];
  for (const value of malicious) {
    for (const field of ["note", "category"]) {
      const response = app.post({ action: "create", session: user.session, transaction: tx({ [field]: value }) });
      assert.equal(response.code, "FORMULA_NOT_ALLOWED");
    }
  }
  assert.equal(app.sheets.get("Transactions").rows.length, 1);
  const original = app.post({ action: "create", session: user.session, transaction: tx({ note: "Chi phí = 10000" }) }).result;
  assert.ok(original.id);
  assert.equal(app.post({ action: "update", session: user.session, transaction: { ...original, note: "=Users!D2" } }).code, "FORMULA_NOT_ALLOWED");
  assert.equal(JSON.parse(app.get({ action: "list", session: user.session })).transactions[0].note, "Chi phí = 10000");
  assert.equal(app.post({ action: "register", email: "=formula@example.com" }).code, "FORMULA_NOT_ALLOWED");
});

test("stored formulas fail closed before evaluated reads; setup neutralizes them without losing IDs", () => {
  const app = backend(), user = verifiedAccount(app);
  const created = app.post({ action: "create", session: user.session, transaction: tx() }).result;
  app.sheets.get("Transactions").rows[1][5] = "=Users!D2";
  const blocked = JSON.parse(app.get({ action: "list", session: user.session }));
  assert.equal(blocked.code, "UNSAFE_SHEET");
  assert.equal(blocked.transactions, undefined);
  const userId = app.sheets.get("Users").rows[1][0];
  assert.match(app.context.setupSheets(), /Disabled formulas: 1/);
  const rows = JSON.parse(app.get({ action: "list", session: user.session })).transactions;
  assert.equal(rows[0].id, created.id);
  assert.equal(rows[0].note, "[Công thức đã bị chặn] =Users!D2");
  assert.equal(app.sheets.get("Users").rows[1][0], userId);
  assert.equal(app.sheets.get("Transactions").getDataRange().getFormulas()[1][5], "");
});

test("setup neutralizes formulas in Users and Categories too and remains idempotent", () => {
  const app = backend();
  app.sheets.get("Users").appendRow([randomUUID(), "=Transactions!F2"]);
  app.sheets.get("Categories").rows[1][1] = "=Users!B2";
  assert.match(app.context.setupSheets(), /Disabled formulas: 2/);
  assert.match(app.context.setupSheets(), /Disabled formulas: 0/);
  assert.match(app.sheets.get("Users").rows[1][1], /^\[Công thức đã bị chặn\]/);
});

test("registration issues no session and stores no caller-chosen password until verification", () => {
  const app = backend();
  const registered = app.post({ action: "register", email: "owner@gmail.com", password: "attacker-password" });
  assert.equal(registered.ok, true);
  assert.equal(registered.result.session, undefined);
  assert.equal(app.sheets.get("Users").rows[1][3], "");
  assert.equal(app.post({ action: "login", email: "owner@gmail.com", password: "attacker-password" }).code, "EMAIL_VERIFICATION_REQUIRED");
  const verifyToken = link(app, "verify");
  assert.notEqual(app.sheets.get("Users").rows[1][7], verifyToken);
  assert.equal(app.post({ action: "resetPassword", resetToken: verifyToken, password: "owner-new-password" }).ok, false);
  assert.equal(app.post({ action: "verifyEmail", verifyToken: verifyToken.slice(0, -1) + "x", password: "owner-new-password" }).ok, false);
  assert.equal(app.post({ action: "verifyEmail", verifyToken, password: "owner-new-password" }).ok, true);
  assert.equal(app.post({ action: "verifyEmail", verifyToken, password: "attacker-password" }).ok, false);
  assert.equal(app.post({ action: "login", email: "owner@gmail.com", password: "attacker-password" }).ok, false);
  assert.equal(app.post({ action: "login", email: "owner@gmail.com", password: "owner-new-password" }).ok, true);
});

test("verification links expire and resending replaces the previous token", () => {
  const app = backend(), email = "owner@example.com";
  app.post({ action: "register", email });
  const first = link(app, "verify");
  app.advance(61000);
  app.post({ action: "register", email });
  const second = link(app, "verify");
  assert.notEqual(first, second);
  assert.equal(app.post({ action: "verifyEmail", verifyToken: first, password: "owner-new-password" }).ok, false);
  app.advance(16 * 60000);
  assert.equal(app.post({ action: "verifyEmail", verifyToken: second, password: "owner-new-password" }).ok, false);
});

test("Google ownership clears legacy attacker password, outstanding links and previous sessions", () => {
  const app = backend(), id = randomUUID(), email = "owner@gmail.com";
  // Existing pre-upgrade account: unknown password origin and unverified email.
  app.sheets.get("Users").appendRow([id, email, "legacy-salt", "legacy-hash", "old", "", 0, "old-reset-digest", Date.now() + 60000, 0]);
  const attackerSession = app.context.makeSession_(id, email, 0).session;
  const owner = google(app, email);
  assert.equal(owner.ok, true);
  assert.equal(owner.result.session.split(".")[1], id);
  const row = app.sheets.get("Users").rows[1];
  assert.equal(row[2], ""); assert.equal(row[3], ""); assert.equal(row[7], ""); assert.equal(row[8], "");
  assert.ok(row[10]); assert.equal(row[5], "google:owner-sub");
  assert.equal(app.post({ action: "login", email, password: "attacker-password" }).ok, false);
  assert.equal(JSON.parse(app.get({ action: "validateSession", session: attackerSession })).code, "UNAUTH");
  assert.equal(JSON.parse(app.get({ action: "validateSession", session: owner.result.session })).ok, true);
});

test("pending registration cannot hijack Google; verification token is invalid after Google claim", () => {
  const app = backend(), email = "owner@gmail.com";
  app.post({ action: "register", email, password: "attacker-password" });
  const oldToken = link(app, "verify"), id = app.sheets.get("Users").rows[1][0];
  const owner = google(app, email);
  assert.equal(owner.result.session.split(".")[1], id);
  assert.equal(app.post({ action: "verifyEmail", verifyToken: oldToken, password: "attacker-password" }).ok, false);
  assert.equal(app.sheets.get("Users").rows[1][3], "");
});

test("verified local account can safely link Google and keeps its data and verified password", () => {
  const app = backend(), email = "owner@gmail.com", user = verifiedAccount(app, email);
  const record = app.post({ action: "create", session: user.session, transaction: tx() }).result;
  const owner = google(app, email);
  assert.equal(owner.result.session.split(".")[1], user.session.split(".")[1]);
  assert.equal(JSON.parse(app.get({ action: "validateSession", session: user.session })).code, "UNAUTH");
  assert.equal(app.post({ action: "login", email, password: "test-password-strong" }).ok, true);
  assert.equal(JSON.parse(app.get({ action: "list", session: owner.result.session })).transactions[0].id, record.id);
  assert.equal(google(app, email, "different-sub").ok, false);
});

test("passwords use salted bcrypt cost 12, reject weak or truncated input, and never upgrade legacy hashes silently", () => {
  const app = backend(), password = "a-private-passphrase";
  verifiedAccount(app, "one@example.com", password);
  verifiedAccount(app, "two@example.com", password);
  const one = app.sheets.get("Users").rows[1], two = app.sheets.get("Users").rows[2];
  assert.match(one[3], /^\$2b\$12\$/);
  assert.equal(bcrypt.compareSync(password, one[3]), true);
  assert.notEqual(one[3], two[3]);
  assert.equal(one[11], "bcrypt-12-v1");
  app.post({ action: "register", email: "three@example.com" });
  const token = link(app, "verify");
  for (const invalid of ["short", "a".repeat(73), "ế".repeat(25), "😀".repeat(6)]) assert.equal(app.post({ action: "verifyEmail", verifyToken: token, password: invalid }).ok, false);
  assert.equal(app.post({ action: "verifyEmail", verifyToken: token, password: "ế".repeat(12) }).ok, true);
  const id = randomUUID();
  app.sheets.get("Users").appendRow([id, "legacy@example.com", "salt", "old-sha256-hash"]);
  assert.equal(app.post({ action: "login", email: "legacy@example.com", password: "legacy-password" }).code, "EMAIL_VERIFICATION_REQUIRED");
});

test("logout revokes copied sessions on the server and a new login is independent", () => {
  const app = backend(), user = verifiedAccount(app);
  const copied = user.session;
  const second = app.post({ action: "login", email: user.email, password: "test-password-strong" }).result.session;
  assert.notEqual(second, copied);
  assert.equal(app.post({ action: "logout", session: copied }).ok, true);
  for (const session of [copied, second]) assert.equal(JSON.parse(app.get({ action: "list", session })).code, "UNAUTH");
  const login = app.post({ action: "login", email: user.email, password: "test-password-strong" });
  assert.equal(JSON.parse(app.get({ action: "list", session: login.result.session })).ok, true);
});

test("sessions expire in eight hours; old-format or modified signed sessions cannot be reused", () => {
  const app = backend(), user = verifiedAccount(app);
  const parts = user.session.split(".");
  assert.equal(parts[0], "v4");
  assert.equal(Number(parts[2]), user.expiresAt);
  const oldBody = parts[1] + "." + parts[2] + "." + parts[3];
  const oldSession = oldBody + "." + app.context.sign_(oldBody);
  assert.equal(JSON.parse(app.get({ action: "list", session: oldSession })).code, "UNAUTH");
  const modified = [...parts]; modified[1] = randomUUID();
  assert.equal(JSON.parse(app.get({ action: "list", session: modified.join(".") })).code, "UNAUTH");
  app.advance(8 * 3600000);
  assert.equal(JSON.parse(app.get({ action: "list", session: user.session })).code, "UNAUTH");
});

test("login rate limit survives cache eviction, normalizes email and resets after the window", () => {
  const app = backend(), user = verifiedAccount(app);
  for (let i = 0; i < 7; i++) assert.notEqual(app.post({ action: "login", email: " TEST@EXAMPLE.COM ", password: "wrong-password" }).code, "RATE_LIMIT");
  app.cache.clear();
  assert.equal(app.post({ action: "login", email: user.email, password: "test-password-strong" }).code, "RATE_LIMIT");
  app.advance(15 * 60000);
  assert.equal(app.post({ action: "login", email: user.email, password: "test-password-strong" }).ok, true);
});

test("registration and recovery have per-email and shared mail limits", () => {
  const app = backend();
  for (let i = 0; i < 3; i++) { assert.equal(app.post({ action: "register", email: "owner@example.com" }).ok, true); app.advance(61000); }
  assert.equal(app.mail.length, 3);
  assert.equal(app.post({ action: "register", email: "owner@example.com" }).code, "RATE_LIMIT");
  for (let i = 0; i < 3; i++) { assert.equal(app.post({ action: "forgotPassword", email: "owner@example.com" }).ok, true); app.advance(61000); }
  assert.equal(app.post({ action: "forgotPassword", email: "owner@example.com" }).code, "RATE_LIMIT");
  app.context.withSecurityLock_(() => {
    for (let i = app.mail.length; i < 20; i++) app.context.reserveMail_();
    assert.throws(() => app.context.reserveMail_(), /quá nhiều/);
  });
});

test("registration is globally bounded and closing registration applies to email and Google consistently", () => {
  const app = backend();
  for (let i = 0; i < 10; i++) assert.equal(app.post({ action: "register", email: `user${i}@example.com` }).ok, true);
  assert.equal(app.post({ action: "register", email: "overflow@example.com" }).code, "RATE_LIMIT");
  assert.equal(app.sheets.get("Users").rows.length, 11);
  const closed = backend();
  closed.properties.set("ALLOW_REGISTRATION", "false");
  closed.post({ action: "register", email: "new@example.com" });
  assert.equal(closed.mail.length, 0);
  assert.equal(google(closed, "new@gmail.com").ok, false);
  closed.properties.set("ALLOW_REGISTRATION", "true");
  assert.equal(google(closed, "new@gmail.com").ok, true);
  closed.post({ action: "register", email: "new@example.com" });
  assert.equal(closed.mail.length, 1);
});

test("missing upgrade blocks API access and missing bcrypt fails setup", () => {
  const app = backend();
  app.properties.delete("SECURITY_SCHEMA");
  assert.equal(app.post({ action: "register", email: "test@example.com" }).ok, false);
  assert.equal(JSON.parse(app.get({ action: "list", session: "anything" })).ok, false);
  app.context.ExpenseBcrypt = undefined;
  assert.throws(() => app.context.setupSheets(), /Bcrypt.gs/);
});

test("mail delivery failure leaves no usable new token and consumes the shared send budget", () => {
  const app = backend();
  app.context.MailApp.sendEmail = () => { throw new Error("Provider failed"); };
  const response = app.post({ action: "register", email: "owner@example.com" });
  assert.equal(response.ok, false);
  assert.equal(app.sheets.get("Users").rows[1][7], "");
  assert.equal(app.sheets.get("Users").rows[1][12], "");
  assert.ok([...app.properties.keys()].some(key => key.startsWith("rl:mail-day:")));
});

test("oversized requests and unsafe category sheets fail closed", () => {
  const app = backend();
  const response = JSON.parse(app.context.doPost({ postData: { contents: "x".repeat(20001) } }).text);
  assert.equal(response.ok, false);
  app.sheets.get("Categories").rows[1][1] = "=Users!D2";
  assert.equal(JSON.parse(app.get({ action: "categories" })).code, "UNSAFE_SHEET");
});

test("public registration allows different email domains but never shares their transactions", () => {
  const app = backend(), first = verifiedAccount(app, "first@example.com"), second = verifiedAccount(app, "second@another.example");
  const created = app.post({ action: "create", session: first.session, transaction: tx() }).result;
  assert.equal(JSON.parse(app.get({ action: "list", session: first.session })).transactions.length, 1);
  assert.equal(JSON.parse(app.get({ action: "list", session: second.session })).transactions.length, 0);
  assert.equal(app.post({ action: "update", session: second.session, transaction: { ...created, note: "Không được sửa dữ liệu người khác" } }).ok, false);
  assert.equal(app.post({ action: "delete", session: second.session, id: created.id }).ok, false);
  app.properties.set("ALLOW_REGISTRATION", "false");
  assert.equal(app.post({ action: "login", email: first.email, password: "test-password-strong" }).ok, true);
});
