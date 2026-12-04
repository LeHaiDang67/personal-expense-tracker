import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createHash, createHmac, randomUUID } from "node:crypto";

// In-memory Apps Script services: tests never touch the deployed spreadsheet.
export function backend() {
  const sheets = new Map(), properties = new Map(), cache = new Map(), mail = [];
  let now = Date.now();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  class Sheet {
    rows = [];
    getLastRow() { return this.rows.length; }
    appendRow(row) { this.rows.push([...row]); }
    setFrozenRows() {}
    getDataRange() {
      return {
        getFormulas: () => this.rows.map(row => row.map(value => typeof value === "string" && value.startsWith("=") ? value : "")),
        getValues: () => this.rows.map(row => row.map(value => {
          if (typeof value === "string" && value.startsWith("=")) throw new Error("Formula evaluation attempted in test");
          return value;
        }))
      };
    }
    deleteRow(row) { this.rows.splice(row - 1, 1); }
    getRange(row, column) {
      return {
        getValue: () => this.rows[row - 1]?.[column - 1] ?? "",
        setValue: value => this.getRange(row, column).setValues([[value]]),
        setValues: values => values.forEach((line, i) => line.forEach((value, j) => {
          this.rows[row - 1 + i] ||= [];
          this.rows[row - 1 + i][column - 1 + j] = value;
        }))
      };
    }
  }
  const book = { getSheetByName: name => sheets.get(name), insertSheet: name => { const sheet = new Sheet(); sheets.set(name, sheet); return sheet; } };
  const context = vm.createContext({
    Date: Clock,
    SpreadsheetApp: { openById: () => book, flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties.get(key), setProperty: (key, value) => properties.set(key, value), getProperties: () => Object.fromEntries(properties), deleteProperty: key => properties.delete(key) }) },
    CacheService: { getScriptCache: () => ({ get: key => cache.get(key), put: (key, value) => cache.set(key, value) }) },
    Utilities: {
      getUuid: randomUUID, Charset: { UTF_8: "utf8" }, DigestAlgorithm: { SHA_256: "sha256" },
      computeDigest: (_, value) => [...createHash("sha256").update(value).digest()],
      computeHmacSha256Signature: (value, key) => [...createHmac("sha256", key).update(value).digest()]
    },
    MailApp: { sendEmail: message => mail.push(message), getRemainingDailyQuota: () => 100 },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(context.googleClaims) }) },
    ContentService: { MimeType: { JSON: "json", JAVASCRIPT: "js" }, createTextOutput: text => ({ text, setMimeType() { return this; } }) }
  });
  for (const file of ["Bcrypt.gs", "Security.gs", "Code.gs"]) vm.runInContext(readFileSync(new URL("../../google-apps-script/" + file, import.meta.url), "utf8"), context);
  context.setupSheets();
  const token = vm.runInContext("API_TOKEN", context);
  properties.set("APP_URL", "https://expenses.example.com/");
  function post(payload) {
    return JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ token, requestId: randomUUID(), ...payload }) } }).text);
  }
  function get(params) { return context.doGet({ parameter: { token, ...params } }).text; }
  return { context, sheets, properties, cache, mail, token, post, get, advance: ms => { now += ms; } };
}

export function verifiedAccount(app, email = "test@example.com", password = "test-password-strong") {
  const result = app.post({ action: "register", email });
  if (!result.ok) throw new Error(result.error);
  const verifyToken = app.mail.at(-1).body.match(/#verify=([\w-]+)/)[1];
  const verified = app.post({ action: "verifyEmail", verifyToken, password });
  if (!verified.ok) throw new Error(verified.error);
  const login = app.post({ action: "login", email, password });
  if (!login.ok) throw new Error(login.error);
  return login.result;
}
