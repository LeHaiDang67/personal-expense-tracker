/**
 * Personal Expense Tracker - Google Apps Script API
 *
 * 1. Create a Google Spreadsheet.
 * 2. Copy its ID into SPREADSHEET_ID below.
 * 3. Set API_TOKEN to the same value as VITE_API_TOKEN in the React app.
 * 4. Add Security.gs and Bcrypt.gs. Run setupSheets() and authorize.
 * 5. Deploy as Web App (Execute as: Me; Who has access: Anyone).
 *
 * This is a lightweight personal-use API. Because the frontend is static,
 * its token is visible to visitors. Do not use this pattern for sensitive
 * financial or multi-user applications.
 */

const SPREADSHEET_ID = "1Paf56UERH3cz-xW-dSl4sAWVFSD5LXAo5pg5BFw5rWw";
const API_TOKEN = "ExpenseTracker26AbCdEf1234567890XyZ";
const TRANSACTIONS_SHEET = "Transactions";
const CATEGORIES_SHEET = "Categories";
const USERS_SHEET = "Users";

function setupSheets() {
  initializeSecuritySecret_();
  // Request the mail permission during setup without sending any message.
  MailApp.getRemainingDailyQuota();
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let tx = ss.getSheetByName(TRANSACTIONS_SHEET);
  if (!tx) tx = ss.insertSheet(TRANSACTIONS_SHEET);
  if (tx.getLastRow() === 0) {
    tx.appendRow(["id", "date", "type", "amount", "category", "note", "createdAt", "updatedAt", "userId"]);
    tx.setFrozenRows(1);
  } else if (tx.getRange(1, 9).getValue() !== "userId") {
    tx.getRange(1, 9).setValue("userId");
  }

  let users = ss.getSheetByName(USERS_SHEET);
  if (!users) users = ss.insertSheet(USERS_SHEET);
  if (users.getLastRow() === 0) {
    users.appendRow(["id", "email", "salt", "passwordHash", "createdAt"]);
    users.setFrozenRows(1);
  }

  users.getRange(1, 6, 1, 5).setValues([["googleSub", "authVersion", "resetHash", "resetExpires", "resetSent"]]);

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
  const report = upgradeSecurity_();
  console.log(report);
  return report;
}


function doGet(e) {
  const params = (e && e.parameter) || {};
  const callback = params.callback;

  try {
    authorize_(params.token);
    securityReady_();

    const action = params.action || "list";
    let result;

    switch (action) {
      case "health":
        result = {
          ok: true,
          message: "API is running",
          securityVersion: SECURITY_SCHEMA
        };
        break;

      case "receipt": {
        const receipt = CacheService.getScriptCache().get("receipt:" + String(params.requestId || ""));
        result = receipt ? JSON.parse(receipt) : { ok: true, pending: true };
        break;
      }

      case "list":
        result = {
          ok: true,
          transactions: listTransactions_(
            userFromSession_(params.session)
          )
        };
        break;

      case "categories":
      case "getCategories":
        result = {
          ok: true,
          categories: listCategories_()
        };
        break;

      case "validateSession":
        result = {
          ok: true,
          userId: userFromSession_(params.session)
        };
        break;

      default:
        throw new Error("Unsupported GET action: " + action);
    }

    return output_(result, callback);

  } catch (err) {
    return output_({
      ok: false,
      error: String(err.message || err),
      code: err.code || ""
    }, callback);
  }
}


function doPost(e) {
  let requestId = "";
  let response;
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw) throw new Error("Missing request body.");
    if (raw.length > 20000) throw new Error("Request body is too large.");
    const payload = JSON.parse(raw);
    authorize_(payload.token);
    securityReady_();
    requestId = String(payload.requestId || "");
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw new Error("Invalid request id.");
    enforceLimits_(payload);
    let result;
    switch (payload.action) {
      case "login": result = login_(payload.email, payload.password, payload.rememberMe); break;
      case "register": result = register_(payload.email); break;
      case "verifyEmail": result = verifyEmail_(payload.verifyToken, payload.password); break;
      case "logout": result = logout_(payload.session); break;
      case "googleLogin": result = googleLogin_(payload.credential, payload.rememberMe); break;
      case "forgotPassword": result = forgotPassword_(payload.email); break;
      case "resetPassword": result = resetPassword_(payload.resetToken, payload.password); break;
      case "session": result = sessionInfo_(payload.session); break;
      case "list": result = {
        transactions: listTransactions_(userFromSession_(payload.session)),
        categories: listCategories_()
      }; break;
      case "health": result = { securityVersion: SECURITY_SCHEMA, cookieSessions: true }; break;
      default: {
        const userId = userFromSession_(payload.session);
        if (payload.action === "create") result = createTransaction_(payload.transaction, userId);
        else if (payload.action === "update") result = updateTransaction_(payload.transaction, userId);
        else if (payload.action === "delete") result = deleteTransaction_(payload.id, userId);
        else throw new Error("Unsupported POST action.");
      }
    }
    SpreadsheetApp.flush();
    response = { ok: true, result: result };
  } catch (err) {
    response = { ok: false, error: String(err.message || err), code: err.code || "" };
  }
  if (/^[0-9a-f-]{36}$/i.test(requestId)) {
    CacheService.getScriptCache().put("receipt:" + requestId, JSON.stringify(response), 600);
  }
  return output_(response);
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

function listTransactions_(userId) {
  const sheet = sheet_();
  const values = safeValues_(sheet);
  if (values.length <= 1) return [];
  return values.slice(1).filter(row => row[0] !== "" && String(row[8] || "") === userId).map(row => ({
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

function listCategories_() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(CATEGORIES_SHEET);
  if (!sheet) return [];
  return safeValues_(sheet).slice(1).map(row => ({ type: String(row[0]), name: String(row[1]) }));
}

function createTransaction_(input, userId) {
  const tx = validateTransaction_(input, false);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const now = new Date().toISOString();
    const id = String(input.clientId || Utilities.getUuid());
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid transaction id.");
    const sheet = sheet_();
    const existing = listTransactions_(userId).find(row => row.id === id);
    if (existing) return existing;
    sheet.appendRow([id, tx.date, tx.type, tx.amount, tx.category, tx.note, now, now, userId]);
    return { ...tx, id: id, createdAt: now, updatedAt: now };
  } finally {
    lock.releaseLock();
  }
}

function updateTransaction_(input, userId) {
  const tx = validateTransaction_(input, true);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = sheet_();
    const values = safeValues_(sheet);
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][0]) === tx.id && String(values[i][8] || "") === userId) {
        const createdAt = values[i][6] || new Date().toISOString();
        const updatedAt = new Date().toISOString();
        sheet.getRange(i + 1, 1, 1, 9).setValues([[
          tx.id, tx.date, tx.type, tx.amount, tx.category, tx.note,
          createdAt, updatedAt, userId
        ]]);
        return { ...tx, createdAt: String(createdAt), updatedAt: updatedAt };
      }
    }
    throw new Error("Transaction not found.");
  } finally {
    lock.releaseLock();
  }
}

function deleteTransaction_(id, userId) {
  if (!id) throw new Error("Transaction id is required.");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = sheet_();
    const values = safeValues_(sheet);
    for (let i = values.length - 1; i >= 1; i--) {
      if (String(values[i][0]) === String(id) && String(values[i][8] || "") === userId) {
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
  assertPlainText_(category);
  assertPlainText_(note);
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
