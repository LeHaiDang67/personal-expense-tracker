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
const API_TOKEN = "ExpenseTracker26AbCdEf1234567890XyZ";
const TRANSACTIONS_SHEET = "Transactions";
const CATEGORIES_SHEET = "Categories";
const USERS_SHEET = "Users";
const SESSION_DAYS = 365;
const HASH_ROUNDS = 1000;

function setupSheets() {
  sessionSecret_();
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
  return "Sheets are ready.";
}


function doGet(e) {
  const params = (e && e.parameter) || {};
  const callback = params.callback;

  try {
    authorize_(params.token);

    const action = params.action || "list";
    let result;

    switch (action) {
      case "health":
        result = {
          ok: true,
          message: "API is running",
          spreadsheet: SPREADSHEET_ID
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
    const payload = JSON.parse(raw);
    authorize_(payload.token);
    requestId = String(payload.requestId || "");
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw new Error("Invalid request id.");
    let result;
    switch (payload.action) {
      case "login": result = login_(payload.email, payload.password); break;
      case "register": result = register_(payload.email, payload.password); break;
      case "googleLogin": result = googleLogin_(payload.credential); break;
      case "forgotPassword": result = forgotPassword_(payload.email); break;
      case "resetPassword": result = resetPassword_(payload.resetToken, payload.password); break;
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

// ---------- Auth (email + password) ----------

function authError_(msg) {
  const err = new Error(msg);
  err.code = "UNAUTH";
  return err;
}

function usersSheet_() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(USERS_SHEET);
  if (!sheet) throw new Error("Users sheet not found. Run setupSheets() first.");
  return sheet;
}

function toHex_(bytes) {
  return bytes.map(b => ("0" + (b & 0xff).toString(16)).slice(-2)).join("");
}

function hashPassword_(password, salt) {
  let h = salt + ":" + password;
  for (let i = 0; i < HASH_ROUNDS; i++) {
    h = toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  }
  return h;
}

function sessionSecret_() {
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty("SESSION_SECRET");
  if (secret) return secret;
  // Initialize before deployment with setupSheets; keep this key server-side.
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const value = props.getProperty("SESSION_SECRET") || Utilities.getUuid() + Utilities.getUuid();
    props.setProperty("SESSION_SECRET", value);
    return value;
  } finally { lock.releaseLock(); }
}

function sign_(text) {
  return toHex_(Utilities.computeHmacSha256Signature(text, sessionSecret_()));
}

function makeSession_(userId, email, version) {
  const exp = Date.now() + SESSION_DAYS * 24 * 3600 * 1000;
  const body = userId + "." + exp + "." + String(version || 0);
  return { ok: true, session: body + "." + sign_(body), email: email };
}

function userFromSession_(session) {
  const parts = String(session || "").split(".");
  if (parts.length !== 4) throw authError_("Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.");
  const body = parts.slice(0, 3).join(".");
  if (sign_(body) !== parts[3]) throw authError_("Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.");
  if (Number(parts[1]) < Date.now()) throw authError_("Phiên đăng nhập đã hết hạn.");
  const user = usersSheet_().getDataRange().getValues().slice(1).find(row => String(row[0]) === parts[0]);
  if (!user || String(user[6] || 0) !== parts[2]) throw authError_("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
  return parts[0];
}

function cleanEmail_(email) {
  const e = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 120) throw new Error("Email không hợp lệ.");
  return e;
}

function register_(email, password) {
  const e = cleanEmail_(email);
  const pw = String(password || "");
  if (pw.length < 6 || pw.length > 100) throw new Error("Mật khẩu phải từ 6 ký tự.");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = usersSheet_();
    const values = sheet.getDataRange().getValues();
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][1]).toLowerCase() === e) throw new Error("Email này đã được đăng ký.");
    }
    const id = Utilities.getUuid();
    const salt = Utilities.getUuid();
    sheet.appendRow([id, e, salt, hashPassword_(pw, salt), new Date().toISOString()]);
    return makeSession_(id, e);
  } finally {
    lock.releaseLock();
  }
}

function login_(email, password) {
  const e = cleanEmail_(email);
  const values = usersSheet_().getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][1]).toLowerCase() === e) {
      if (values[i][3] && hashPassword_(String(password || ""), String(values[i][2])) === String(values[i][3])) {
        return makeSession_(String(values[i][0]), e, values[i][6]);
      }
      break;
    }
  }
  throw new Error("Email hoặc mật khẩu không đúng.");
}

function googleLogin_(credential) {
  const clientId = PropertiesService.getScriptProperties().getProperty("GOOGLE_CLIENT_ID");
  if (!clientId) throw new Error("Chưa cấu hình đăng nhập Google trên máy chủ.");
  if (!credential || String(credential).length > 10000) throw new Error("Thông tin Google không hợp lệ.");
  // Google validates the signature. Validate audience, issuer and expiry here too.
  // For a larger deployment, use a dedicated backend with google-auth-library.
  const response = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(credential), { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error("Không xác minh được tài khoản Google.");
  const info = JSON.parse(response.getContentText());
  if (info.aud !== clientId || !["accounts.google.com", "https://accounts.google.com"].includes(info.iss) ||
      !(Number(info.exp) > Date.now() / 1000) || String(info.email_verified) !== "true" || !info.sub) {
    throw new Error("Thông tin Google không hợp lệ hoặc đã hết hạn.");
  }
  const email = cleanEmail_(info.email);
  // Only automatically link addresses for which Google is authoritative.
  if (!email.endsWith("@gmail.com") && !info.hd) throw new Error("Vui lòng dùng Gmail hoặc tài khoản Google Workspace.");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = usersSheet_();
    const values = sheet.getDataRange().getValues();
    let index = values.findIndex((row, i) => i > 0 && String(row[5]) === String(info.sub));
    if (index < 0) index = values.findIndex((row, i) => i > 0 && String(row[1]).toLowerCase() === email);
    if (index > 0) {
      if (values[index][5] && String(values[index][5]) !== String(info.sub)) throw new Error("Email đã liên kết với tài khoản Google khác.");
      sheet.getRange(index + 1, 6).setValue(String(info.sub));
      return makeSession_(String(values[index][0]), String(values[index][1]), values[index][6]);
    }
    const id = Utilities.getUuid();
    sheet.appendRow([id, email, "", "", new Date().toISOString(), String(info.sub), 0]);
    return makeSession_(id, email);
  } finally { lock.releaseLock(); }
}

function resetDigest_(token) {
  return toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8));
}

function forgotPassword_(email) {
  const normalized = cleanEmail_(email);
  const appUrl = String(PropertiesService.getScriptProperties().getProperty("APP_URL") || "").trim();
  const httpsUrl = /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:\/[^?#\s]*)?$/i.test(appUrl);
  const localUrl = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?:\/[^?#\s]*)?$/i.test(appUrl);
  if (!httpsUrl && !localUrl) throw new Error("APP_URL chưa hợp lệ. Dùng địa chỉ HTTPS của web hoặc http://localhost:5173/ khi thử local.");
  const generic = { message: "Nếu email đã đăng ký, bạn sẽ nhận được liên kết đặt lại mật khẩu. Vui lòng kiểm tra cả thư rác." };
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = usersSheet_();
    const values = sheet.getDataRange().getValues();
    const index = values.findIndex((row, i) => i > 0 && String(row[1]).toLowerCase() === normalized);
    if (index < 0 || Date.now() - Number(values[index][9] || 0) < 60000) return generic;
    const token = Utilities.getUuid() + Utilities.getUuid();
    const link = appUrl + "#reset=" + encodeURIComponent(token);
    MailApp.sendEmail({ to: normalized, subject: "Đặt lại mật khẩu Quản lý thu chi", body: "Mở liên kết sau để đặt lại mật khẩu (hết hạn sau 15 phút, chỉ dùng một lần):\n\n" + link + "\n\nNếu bạn không yêu cầu, hãy bỏ qua email này." });
    sheet.getRange(index + 1, 8, 1, 3).setValues([[resetDigest_(token), Date.now() + 15 * 60000, Date.now()]]);
    return generic;
  } finally { lock.releaseLock(); }
}

function resetPassword_(token, password) {
  const pw = String(password || "");
  if (pw.length < 6 || pw.length > 100) throw new Error("Mật khẩu phải có từ 6 đến 100 ký tự.");
  if (!/^[0-9a-f-]{72}$/i.test(String(token || ""))) throw new Error("Liên kết không hợp lệ hoặc đã hết hạn.");
  const digest = resetDigest_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = usersSheet_();
    const values = sheet.getDataRange().getValues();
    const index = values.findIndex((row, i) => i > 0 && String(row[7]) === digest && Number(row[8]) > Date.now());
    if (index < 0) throw new Error("Liên kết không hợp lệ hoặc đã hết hạn. Hãy yêu cầu liên kết mới.");
    const row = values[index];
    const salt = Utilities.getUuid();
    // One atomic row update consumes the link and revokes all previous sessions.
    sheet.getRange(index + 1, 3, 1, 8).setValues([[salt, hashPassword_(pw, salt), row[4], row[5] || "", Number(row[6] || 0) + 1, "", "", row[9] || ""]]);
    return { message: "Đã đặt lại mật khẩu. Bạn có thể đăng nhập bằng mật khẩu mới." };
  } finally { lock.releaseLock(); }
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
  const values = sheet.getDataRange().getValues();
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
    const values = sheet.getDataRange().getValues();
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
    const values = sheet.getDataRange().getValues();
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
