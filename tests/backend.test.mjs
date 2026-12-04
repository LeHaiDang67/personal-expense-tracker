import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { backend, verifiedAccount } from "./helpers/backend.mjs";

const transaction = () => ({ clientId: randomUUID(), date: "2026-12-04", type: "expense", amount: 35000, category: "Ăn uống", note: "Ăn trưa" });
const account = (app, email = "test@example.com") => verifiedAccount(app, email);

test("write receipt confirms a transaction; retry uses the same ID; owners are isolated", () => {
  const app = backend(), user = account(app), other = account(app, "other@example.com"), tx = transaction();
  const requestId = randomUUID();
  const created = app.post({ action: "create", transaction: tx, session: user.session, requestId });
  assert.equal(created.ok, true);
  assert.equal(created.result.id, tx.clientId);
  const receipt = JSON.parse(app.get({ action: "receipt", requestId }));
  assert.deepEqual(receipt.result, created.result);
  app.post({ action: "create", transaction: tx, session: user.session });
  assert.equal(JSON.parse(app.get({ action: "list", session: user.session })).transactions.length, 1);
  assert.equal(JSON.parse(app.get({ action: "list", session: other.session })).transactions.length, 0);
  assert.equal(app.post({ action: "update", session: other.session, transaction: { ...tx, id: tx.clientId } }).ok, false);
  const updated = app.post({ action: "update", session: user.session, transaction: { ...tx, id: tx.clientId, amount: 40000 } });
  assert.equal(updated.result.amount, 40000);
  assert.ok(updated.result.updatedAt);
  assert.equal(app.post({ action: "delete", session: other.session, id: tx.clientId }).ok, false);
  assert.equal(app.post({ action: "delete", session: user.session, id: tx.clientId }).ok, true);
});

test("server validation errors are available through receipts", () => {
  const app = backend(), user = account(app), requestId = randomUUID();
  const response = app.post({ action: "create", transaction: { ...transaction(), amount: -1 }, session: user.session, requestId });
  assert.equal(response.ok, false);
  assert.equal(JSON.parse(app.get({ action: "receipt", requestId })).error, "Invalid amount.");
  assert.equal(JSON.parse(app.get({ action: "receipt", requestId: randomUUID() })).pending, true);
});

test("public API token cannot forge a session; login no longer accepts GET passwords", () => {
  const app = backend(), user = account(app);
  const body = user.session.split(".").slice(0, 3).join(".");
  const forged = body + "." + createHmac("sha256", app.token).update(body).digest("hex");
  assert.equal(JSON.parse(app.get({ action: "list", session: forged })).code, "UNAUTH");
  assert.equal(JSON.parse(app.get({ action: "login", email: "test@example.com", password: "test-password" })).ok, false);
  assert.equal(app.post({ action: "login", email: "test@example.com", password: "test-password-strong" }).ok, true);
});

test("reset is single-use, throttled, expires and revokes previous sessions", () => {
  const app = backend(), user = account(app);
  app.properties.set("APP_URL", "https://expenses.example.com/");
  app.mail.length = 0;
  app.advance(61000);
  const forgot = email => app.post({ action: "forgotPassword", email });
  const known = forgot("test@example.com"), unknown = forgot("missing@example.com");
  assert.deepEqual(known, unknown);
  forgot("test@example.com");
  assert.equal(app.mail.length, 1);
  const resetToken = app.mail[0].body.match(/#reset=([\w-]+)/)[1];
  assert.notEqual(app.sheets.get("Users").rows[1][7], resetToken);
  assert.equal(app.post({ action: "resetPassword", resetToken, password: "new-password-strong" }).ok, true);
  assert.equal(app.post({ action: "resetPassword", resetToken, password: "another-password" }).ok, false);
  assert.equal(JSON.parse(app.get({ action: "list", session: user.session })).code, "UNAUTH");
  assert.equal(app.post({ action: "login", email: user.email, password: "test-password-strong" }).ok, false);
  assert.equal(app.post({ action: "login", email: user.email, password: "new-password-strong" }).ok, true);
  app.sheets.get("Users").rows[1][9] = 0;
  forgot(user.email);
  const expired = app.mail[1].body.match(/#reset=([\w-]+)/)[1];
  app.sheets.get("Users").rows[1][8] = Date.now() - 1;
  assert.equal(app.post({ action: "resetPassword", resetToken: expired, password: "new-password" }).ok, false);
});

test("reset links support local development while rejecting remote HTTP and malformed URLs", () => {
  for (const url of ["http://localhost:5173/", "http://127.0.0.1:5174/", "https://expenses.example.com/tracker/"]) {
    const app = backend(), user = account(app);
    app.mail.length = 0;
    app.advance(61000);
    app.properties.set("APP_URL", url);
    assert.equal(app.post({ action: "forgotPassword", email: user.email }).ok, true);
    assert.ok(app.mail[0].body.includes(url + "#reset="));
  }
  for (const url of ["", "http://expenses.example.com/", "http://localhost.evil.example:5173/", "http://localhost:5173/?a=1", "https://expenses.example.com/#reset=old"]) {
    const app = backend(), user = account(app);
    app.mail.length = 0;
    app.properties.set("APP_URL", url);
    assert.equal(app.post({ action: "forgotPassword", email: user.email }).ok, false);
    assert.equal(app.mail.length, 0);
  }
});

test("Google validates audience, expiry and verified email; existing Gmail keeps its user ID", () => {
  const app = backend(), user = account(app, "test@gmail.com");
  app.properties.set("GOOGLE_CLIENT_ID", "test-client");
  const valid = { aud: "test-client", iss: "https://accounts.google.com", exp: Date.now() / 1000 + 3600, email_verified: "true", sub: "google-user", email: user.email };
  const signIn = claims => { app.context.googleClaims = claims; return app.post({ action: "googleLogin", credential: "test-id-token" }); };
  for (const invalid of [{ aud: "other" }, { exp: 1 }, { email_verified: "false" }, { iss: "evil.example" }]) {
    assert.equal(signIn({ ...valid, ...invalid }).ok, false);
  }
  assert.equal(signIn(valid).result.session.split(".")[0], user.session.split(".")[0]);
  const newUser = signIn({ ...valid, sub: "new-user", email: "new@gmail.com" });
  assert.equal(newUser.ok, true);
  assert.equal(app.post({ action: "login", email: "new@gmail.com", password: "" }).ok, false);
  assert.equal(signIn({ ...valid, sub: "other-sub", email: "third-party@example.com" }).ok, false);
});
