import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createHash, createHmac, randomUUID } from "node:crypto";

// In-memory Apps Script services: tests never touch the deployed spreadsheet.
export function backend() {
  const sheets = new Map(), properties = new Map(), cache = new Map(), mail = [];
  class Sheet {
    rows = [];
    getLastRow() { return this.rows.length; }
    appendRow(row) { this.rows.push([...row]); }
    setFrozenRows() {}
    getDataRange() { return { getValues: () => this.rows.map(row => [...row]) }; }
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
    SpreadsheetApp: { openById: () => book, flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties.get(key), setProperty: (key, value) => properties.set(key, value) }) },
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
  vm.runInContext(readFileSync(new URL("../../google-apps-script/Code.gs", import.meta.url), "utf8"), context);
  context.setupSheets();
  const token = vm.runInContext("API_TOKEN", context);
  function post(payload) {
    return JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ token, requestId: randomUUID(), ...payload }) } }).text);
  }
  function get(params) { return context.doGet({ parameter: { token, ...params } }).text; }
  return { context, sheets, properties, cache, mail, token, post, get };
}
