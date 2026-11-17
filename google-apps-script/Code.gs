/**
 * Personal Expense Tracker - Google Apps Script API
 *
 * 1. Create a Google Spreadsheet.
 * 2. Copy its ID into SPREADSHEET_ID below.
 * 3. Set API_TOKEN to the same value as VITE_API_TOKEN in the React app.
 * 4. Run setupSheets() once from the Apps Script editor and authorize.
 * 5. Deploy as Web App (Execute as: Me; Who has access: Anyone).
 *
 * This is a lightweight personal-use API. Because the frontend is static,
 * its token is visible to visitors. Do not use this pattern for sensitive
 * financial or multi-user applications.
 */

const SPREADSHEET_ID = "1Paf56UERH3cz-xW-dSl4sAWVFSD5LXAo5pg5BFw5rWw";
const API_TOKEN = "x9#mP2$xL8!vQ4%wN7&zB3*jH5(cF1^t";
const TRANSACTIONS_SHEET = "Transactions";
const CATEGORIES_SHEET = "Categories";

function setupSheets() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let tx = ss.getSheetByName(TRANSACTIONS_SHEET);
  if (!tx) tx = ss.insertSheet(TRANSACTIONS_SHEET);
  if (tx.getLastRow() === 0) {
    tx.appendRow(["id", "date", "type", "amount", "category", "note", "createdAt", "updatedAt"]);
    tx.setFrozenRows(1);
  }

  let categories = ss.getSheetByName(CATEGORIES_SHEET);
  if (!categories) categories = ss.insertSheet(CATEGORIES_SHEET);
  if (categories.getLastRow() === 0) {
    categories.appendRow(["type", "name"]);
    [
      ["expense", "Ăn uống"], ["expense", "Di chuyển"], ["expense", "Mua sắm"],
      ["expense", "Nhà cửa"], ["expense", "Hóa đơn"], ["expense", "Sức khỏe"],
      ["expense", "Giải trí"], ["expense", "Giáo dục"], ["expense", "Khác"],
      ["income", "Lương"], ["income", "Thưởng"], ["income", "Đầu tư"],
      ["income", "Thu nhập khác"]
    ].forEach(row => categories.appendRow(row));
    categories.setFrozenRows(1);
  }
  return "Sheets are ready.";
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  const callback = params.callback;
  try {
    authorize_(params.token);
    const action = params.action || "list";
    let result;
    if (action === "health") {
      result = { ok: true, message: "API is running", spreadsheet: SPREADSHEET_ID };
    } else if (action === "list") {
      result = { ok: true, transactions: listTransactions_() };
    } else {
      throw new Error("Unsupported GET action.");
    }
    return output_(result, callback);
  } catch (err) {
    return output_({ ok: false, error: String(err.message || err) }, callback);
  }
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw) throw new Error("Missing request body.");
    const payload = JSON.parse(raw);
    authorize_(payload.token);
    const action = payload.action;
    let result;
    if (action === "create") result = createTransaction_(payload.transaction);
    else if (action === "update") result = updateTransaction_(payload.transaction);
    else if (action === "delete") result = deleteTransaction_(payload.id);
    else throw new Error("Unsupported POST action.");
    return ContentService.createTextOutput(JSON.stringify({ ok: true, result: result }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err.message || err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function authorize_(token) {
  if (!API_TOKEN || API_TOKEN.indexOf("REPLACE_WITH") === 0) {
    throw new Error("API_TOKEN has not been configured in Apps Script.");
  }
  if (token !== API_TOKEN) throw new Error("Unauthorized: invalid API token.");
}

function sheet_() {
  if (!SPREADSHEET_ID || SPREADSHEET_ID.indexOf("PASTE_") === 0) {
    throw new Error("SPREADSHEET_ID has not been configured.");
  }
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(TRANSACTIONS_SHEET);
  if (!sheet) throw new Error("Transactions sheet not found. Run setupSheets() first.");
  return sheet;
}

function listTransactions_() {
  const sheet = sheet_();
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  return values.slice(1).filter(row => row[0] !== "").map(row => ({
    id: String(row[0]),
    date: normalizeDate_(row[1]),
    type: String(row[2]),
    amount: Number(row[3]) || 0,
    category: String(row[4]),
    note: String(row[5] || ""),
    createdAt: String(row[6] || ""),
    updatedAt: String(row[7] || "")
  }));
}

function createTransaction_(input) {
  const tx = validateTransaction_(input, false);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const now = new Date().toISOString();
    const id = Utilities.getUuid();
    sheet_().appendRow([id, tx.date, tx.type, tx.amount, tx.category, tx.note, now, now]);
    return { id: id };
  } finally {
    lock.releaseLock();
  }
}

function updateTransaction_(input) {
  const tx = validateTransaction_(input, true);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = sheet_();
    const values = sheet.getDataRange().getValues();
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][0]) === tx.id) {
        const createdAt = values[i][6] || new Date().toISOString();
        sheet.getRange(i + 1, 1, 1, 8).setValues([[
          tx.id, tx.date, tx.type, tx.amount, tx.category, tx.note,
          createdAt, new Date().toISOString()
        ]]);
        return { id: tx.id };
      }
    }
    throw new Error("Transaction not found.");
  } finally {
    lock.releaseLock();
  }
}

function deleteTransaction_(id) {
  if (!id) throw new Error("Transaction id is required.");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = sheet_();
    const values = sheet.getDataRange().getValues();
    for (let i = values.length - 1; i >= 1; i--) {
      if (String(values[i][0]) === String(id)) {
        sheet.deleteRow(i + 1);
        return { id: String(id) };
      }
    }
    throw new Error("Transaction not found.");
  } finally {
    lock.releaseLock();
  }
}

function validateTransaction_(input, requireId) {
  if (!input) throw new Error("Transaction data is required.");
  const id = String(input.id || "");
  const date = String(input.date || "");
  const type = String(input.type || "");
  const amount = Number(input.amount);
  const category = String(input.category || "").trim();
  const note = String(input.note || "").trim();
  if (requireId && !id) throw new Error("Transaction id is required.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Invalid date. Expected YYYY-MM-DD.");
  if (type !== "income" && type !== "expense") throw new Error("Type must be income or expense.");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000000) throw new Error("Invalid amount.");
  if (!category || category.length > 60) throw new Error("Invalid category.");
  if (note.length > 120) throw new Error("Note is too long.");
  return { id: id, date: date, type: type, amount: Math.round(amount), category: category, note: note };
}

function normalizeDate_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }
  const text = String(value || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = new Date(text);
  if (!isNaN(parsed.getTime())) return Utilities.formatDate(parsed, Session.getScriptTimeZone(), "yyyy-MM-dd");
  return text.slice(0, 10);
}

function output_(data, callback) {
  const json = JSON.stringify(data);
  if (callback) {
    // Restrict callback to a JavaScript identifier to prevent JSONP injection.
    if (!/^[A-Za-z_$][0-9A-Za-z_$]*$/.test(callback)) {
      return ContentService.createTextOutput("/* invalid callback */").setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(callback + "(" + json + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}
