/** Security helpers. Deploy together with Code.gs and Bcrypt.gs. */
const SECURITY_SCHEMA = "4";
const SESSION_HOURS = 8;
const REMEMBER_SESSION_HOURS = 7 * 24;
const BCRYPT_COST = 12;
const PASSWORD_SCHEME = "bcrypt-12-v1";
const USER_WIDTH = 13;

function securityError_(message, code) {
  const error = new Error(message);
  error.code = code || "SECURITY";
  return error;
}

function authError_(message) { return securityError_(message, "UNAUTH"); }

function withSecurityLock_(work) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return work(); } finally { lock.releaseLock(); }
}

function toHex_(bytes) { return bytes.map(b => ("0" + (b & 255).toString(16)).slice(-2)).join(""); }
function resetDigest_(value) { return toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)); }

function initializeSecuritySecret_() {
  if (typeof ExpenseBcrypt === "undefined") throw new Error("Thiếu file Bcrypt.gs. Hãy thêm đủ ba file Apps Script.");
  withSecurityLock_(() => {
    const properties = PropertiesService.getScriptProperties();
    if (!properties.getProperty("SESSION_SECRET")) properties.setProperty("SESSION_SECRET", Utilities.getUuid() + Utilities.getUuid());
  });
}

function sessionSecret_() {
  const secret = PropertiesService.getScriptProperties().getProperty("SESSION_SECRET");
  if (!secret) throw new Error("Hãy chạy setupSheets() trước khi triển khai.");
  return secret;
}

function sign_(value) { return toHex_(Utilities.computeHmacSha256Signature(value, sessionSecret_())); }

function equalSecret_(left, right) {
  const a = String(left), b = String(right);
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}

function securityReady_() {
  if (PropertiesService.getScriptProperties().getProperty("SECURITY_SCHEMA") !== SECURITY_SCHEMA) {
    throw new Error("Hãy sao lưu spreadsheet, thêm đủ ba file Apps Script và chạy setupSheets() để nâng cấp bảo mật.");
  }
}

function assertPlainText_(value) {
  // appendRow/setValues interpret a leading '=' as a formula. Reject at the
  // server, including whitespace/control prefixes; never trust the client UI.
  if (/^[\s\u0000-\u001f\u007f\u200b-\u200f\ufeff]*=/.test(String(value))) {
    throw securityError_("Nội dung không được bắt đầu bằng công thức (=).", "FORMULA_NOT_ALLOWED");
  }
  return value;
}

function safeValues_(sheet) {
  const range = sheet.getDataRange();
  if (range.getFormulas().some(row => row.some(Boolean))) {
    throw securityError_("Phát hiện công thức trong dữ liệu. Chủ ứng dụng cần sao lưu rồi chạy setupSheets() để vô hiệu hóa.", "UNSAFE_SHEET");
  }
  return range.getValues();
}

function upgradeSecurity_() {
  return withSecurityLock_(() => {
    const book = SpreadsheetApp.openById(SPREADSHEET_ID);
    let blocked = 0;
    [TRANSACTIONS_SHEET, USERS_SHEET, CATEGORIES_SHEET].forEach(name => {
      const sheet = book.getSheetByName(name);
      if (!sheet) return;
      // Read the formula strings, not their evaluated values. Preserve each
      // original formula as inert text for inspection instead of deleting it.
      sheet.getDataRange().getFormulas().forEach((row, i) => row.forEach((formula, j) => {
        if (formula) { sheet.getRange(i + 1, j + 1).setValue("[Công thức đã bị chặn] " + formula); blocked++; }
      }));
    });
    const users = book.getSheetByName(USERS_SHEET);
    users.getRange(1, 11, 1, 3).setValues([["emailVerifiedAt", "passwordScheme", "tokenPurpose"]]);
    SpreadsheetApp.flush();
    PropertiesService.getScriptProperties().setProperty("SECURITY_SCHEMA", SECURITY_SCHEMA);
    return "Security v4 ready. Disabled formulas: " + blocked + ". Existing rows and user IDs are preserved.";
  });
}

function usersSheet_() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(USERS_SHEET);
  if (!sheet) throw new Error("Users sheet not found. Run setupSheets() first.");
  return sheet;
}

function userRows_() { return safeValues_(usersSheet_()); }
function userRow_(row) { return Array.from({ length: USER_WIDTH }, (_, i) => row[i] === undefined ? "" : row[i]); }
function writeUser_(sheet, index, row) {
  const values = userRow_(row);
  values.forEach(assertPlainText_);
  sheet.getRange(index + 1, 1, 1, USER_WIDTH).setValues([values]);
}

function cleanEmail_(value) {
  const email = String(value || "").trim().toLowerCase();
  assertPlainText_(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120 || /[\u0000-\u001f\u007f]/.test(email)) throw new Error("Email không hợp lệ.");
  return email;
}

// Durable counters under a script lock. Cache eviction must not reset limits.
// Expired entries are pruned and the number of identity counters is bounded.
function consumeLimit_(scope, identity, maximum, windowMs) {
  const properties = PropertiesService.getScriptProperties();
  const now = Date.now();
  const counters = properties.getProperties();
  let count = 0;
  Object.keys(counters).filter(key => key.startsWith("rl:")).forEach(key => {
    let counter;
    try { counter = JSON.parse(counters[key]); } catch { counter = null; }
    if (!counter || counter.until <= now) properties.deleteProperty(key);
    else count++;
  });
  const key = "rl:" + scope + ":" + resetDigest_(String(identity));
  let counter;
  try { counter = JSON.parse(properties.getProperty(key) || "null"); } catch { counter = null; }
  if (!counter || counter.until <= now) {
    if (count >= 256) throw securityError_("Hệ thống đang bận. Vui lòng thử lại sau.", "RATE_LIMIT");
    counter = { count: 0, until: now + windowMs };
  }
  if (counter.count >= maximum) throw securityError_("Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.", "RATE_LIMIT");
  counter.count++;
  properties.setProperty(key, JSON.stringify(counter));
}

function enforceLimits_(payload) {
  withSecurityLock_(() => {
    consumeLimit_("all-post", "global", 120, 60000);
    const action = payload.action;
    if (!["login", "register", "googleLogin", "forgotPassword", "resetPassword", "verifyEmail"].includes(action)) return;
    consumeLimit_("auth-global", "global", 60, 15 * 60000);
    if (["login", "register", "forgotPassword"].includes(action)) {
      const email = cleanEmail_(payload.email);
      consumeLimit_(action, email, action === "login" ? 8 : 3, action === "login" ? 15 * 60000 : 3600000);
    }
    if (action === "googleLogin") consumeLimit_("google-global", "global", 30, 15 * 60000);
  });
}

function reserveMail_() {
  consumeLimit_("mail-hour", "global", 20, 3600000);
  consumeLimit_("mail-day", "global", 80, 24 * 3600000);
  if (MailApp.getRemainingDailyQuota() < 1) throw securityError_("Tạm hết hạn mức gửi email. Vui lòng thử lại sau.", "MAIL_LIMIT");
}

function passwordValue_(value) {
  const password = String(value || "");
  if (Array.from(password).length < 12 || ExpenseBcrypt.truncates(password)) throw new Error("Mật khẩu cần ít nhất 12 ký tự và tối đa 72 byte UTF-8 (ký tự có dấu có thể chiếm nhiều byte).");
  return password;
}

function hashPassword_(password) {
  const value = passwordValue_(password);
  // An explicit salt avoids depending on browser/Node randomness in Apps Script.
  const entropy = Utilities.computeHmacSha256Signature(Utilities.getUuid() + Utilities.getUuid(), sessionSecret_());
  const salt = "$2b$" + BCRYPT_COST + "$" + ExpenseBcrypt.encodeBase64(entropy.map(b => b & 255), 16);
  return ExpenseBcrypt.hashSync(value, salt);
}

function makeSession_(userId, email, version, rememberMe) {
  const exp = Date.now() + (rememberMe === true ? REMEMBER_SESSION_HOURS : SESSION_HOURS) * 3600000;
  const body = ["v4", userId, exp, Number(version || 0), Utilities.getUuid()].join(".");
  return { ok: true, session: body + "." + sign_(body), email, expiresAt: exp, rememberMe: rememberMe === true };
}

function userFromSession_(session) {
  const parts = String(session || "").split(".");
  if (parts.length !== 6 || parts[0] !== "v4" || !/^[a-f0-9]{64}$/.test(parts[5]) || !equalSecret_(sign_(parts.slice(0, 5).join(".")), parts[5])) {
    throw authError_("Phiên không hợp lệ. Vui lòng đăng nhập lại.");
  }
  const expires = Number(parts[2]);
  if (!Number.isSafeInteger(expires) || expires <= Date.now() || expires > Date.now() + REMEMBER_SESSION_HOURS * 3600000) throw authError_("Phiên đã hết hạn. Vui lòng đăng nhập lại.");
  const user = userRows_().slice(1).find(row => String(row[0]) === parts[1]);
  if (!user || !user[10] || String(user[6] || 0) !== parts[3]) throw authError_("Phiên đã bị thu hồi. Vui lòng đăng nhập lại.");
  return parts[1];
}

function sessionInfo_(session) {
  const userId = userFromSession_(session);
  const user = userRows_().slice(1).find(row => String(row[0]) === userId);
  return { email: String(user[1]), expiresAt: Number(String(session).split(".")[2]) };
}

function logout_(session) {
  return withSecurityLock_(() => {
    const userId = userFromSession_(session);
    const sheet = usersSheet_(), rows = userRows_();
    const index = rows.findIndex((row, i) => i > 0 && String(row[0]) === userId);
    const row = userRow_(rows[index]);
    row[6] = Number(row[6] || 0) + 1;
    writeUser_(sheet, index, row);
    return { message: "Đã đăng xuất và thu hồi các phiên trên mọi thiết bị." };
  });
}

function appUrl_() {
  const value = String(PropertiesService.getScriptProperties().getProperty("APP_URL") || "").trim();
  if (!/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:\/[^?#\s]*)?$/i.test(value) && !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?:\/[^?#\s]*)?$/i.test(value)) {
    throw new Error("APP_URL chưa hợp lệ. Dùng địa chỉ HTTPS của web hoặc http://localhost:5173/ khi thử local.");
  }
  return value;
}

function sendAccountLink_(sheet, index, original, purpose) {
  const url = appUrl_();
  const row = userRow_(original);
  if (Date.now() - Number(row[9] || 0) < 60000) return;
  reserveMail_();
  const token = Utilities.getUuid() + Utilities.getUuid();
  const fragment = purpose === "verify" ? "verify" : "reset";
  const subject = purpose === "verify" ? "Xác minh email Quản lý thu chi" : "Đặt lại mật khẩu Quản lý thu chi";
  const body = "Mở liên kết sau để xác minh quyền sở hữu email và tự đặt mật khẩu. Liên kết hết hạn sau 15 phút, chỉ dùng một lần:\n\n" + url + "#" + fragment + "=" + encodeURIComponent(token) + "\n\nKhông chia sẻ liên kết. Nếu bạn không yêu cầu, hãy bỏ qua email này.";
  row[7] = resetDigest_(token); row[8] = Date.now() + 15 * 60000; row[9] = Date.now(); row[12] = purpose;
  // Persist before sending; restore the previous state if the mail service fails.
  writeUser_(sheet, index, row);
  SpreadsheetApp.flush();
  try { MailApp.sendEmail({ to: String(row[1]), subject, body }); }
  catch (error) { writeUser_(sheet, index, original); throw new Error("Không gửi được email. Vui lòng thử lại sau."); }
}

function register_(email) {
  const normalized = cleanEmail_(email);
  const generic = { message: "Nếu email đủ điều kiện, bạn sẽ nhận được liên kết xác minh để tự đặt mật khẩu. Nếu đã có tài khoản, hãy đăng nhập hoặc dùng Quên mật khẩu." };
  appUrl_();
  return withSecurityLock_(() => {
    if (PropertiesService.getScriptProperties().getProperty("ALLOW_REGISTRATION") === "false") return generic;
    const sheet = usersSheet_(), rows = userRows_();
    let index = rows.findIndex((row, i) => i > 0 && String(row[1]).toLowerCase() === normalized);
    if (index > 0 && rows[index][10]) return generic;
    if (index < 0) {
      consumeLimit_("registration-global", "global", 10, 3600000);
      const row = userRow_([Utilities.getUuid(), normalized, "", "", new Date().toISOString(), "", 0]);
      index = rows.length;
      writeUser_(sheet, index, row);
      rows.push(row);
    }
    // No caller-chosen password or session is stored before email ownership.
    sendAccountLink_(sheet, index, rows[index], "verify");
    return generic;
  });
}

function login_(email, password, rememberMe) {
  const normalized = cleanEmail_(email);
  const row = userRows_().slice(1).find(value => String(value[1]).toLowerCase() === normalized);
  if (!row) throw new Error("Email hoặc mật khẩu không đúng.");
  if (!row[10] || (row[3] && row[11] !== PASSWORD_SCHEME)) {
    throw securityError_("Tài khoản cần xác minh email. Chọn Xác minh email hoặc Quên mật khẩu để nhận liên kết và đặt mật khẩu mới.", "EMAIL_VERIFICATION_REQUIRED");
  }
  const candidate = String(password || "");
  if (!row[3] || ExpenseBcrypt.truncates(candidate) || !/^\$2b\$12\$/.test(String(row[3])) || !ExpenseBcrypt.compareSync(candidate, String(row[3]))) throw new Error("Email hoặc mật khẩu không đúng.");
  return makeSession_(String(row[0]), normalized, row[6], rememberMe);
}

function googleLogin_(credential, rememberMe) {
  const clientId = PropertiesService.getScriptProperties().getProperty("GOOGLE_CLIENT_ID");
  if (!clientId) throw new Error("Chưa cấu hình đăng nhập Google trên máy chủ.");
  if (!credential || String(credential).length > 10000) throw new Error("Thông tin Google không hợp lệ.");
  const response = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(credential), { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error("Không xác minh được tài khoản Google.");
  const info = JSON.parse(response.getContentText());
  if (info.aud !== clientId || !["accounts.google.com", "https://accounts.google.com"].includes(info.iss) || !(Number(info.exp) > Date.now() / 1000) || String(info.email_verified) !== "true" || !/^[a-z0-9_-]{1,255}$/i.test(String(info.sub || ""))) throw new Error("Thông tin Google không hợp lệ hoặc đã hết hạn.");
  const email = cleanEmail_(info.email);
  if (!email.endsWith("@gmail.com") && !info.hd) throw new Error("Vui lòng dùng Gmail hoặc tài khoản Google Workspace để đăng nhập Google.");
  return withSecurityLock_(() => {
    const sheet = usersSheet_(), rows = userRows_(), subject = "google:" + info.sub;
    let index = rows.findIndex((row, i) => i > 0 && String(row[5]) === subject);
    if (index < 0) index = rows.findIndex((row, i) => i > 0 && String(row[1]).toLowerCase() === email);
    let row;
    if (index < 0) {
      if (PropertiesService.getScriptProperties().getProperty("ALLOW_REGISTRATION") === "false") throw new Error("Đăng ký mới đang tạm đóng.");
      consumeLimit_("registration-global", "global", 10, 3600000);
      row = userRow_([Utilities.getUuid(), email, "", "", new Date().toISOString(), subject, 0]);
      index = rows.length;
    } else {
      row = userRow_(rows[index]);
      if (row[10] && row[5] && String(row[5]) !== subject) throw new Error("Email đã liên kết với tài khoản Google khác.");
      if (!row[10] || row[5] !== subject) {
        // Claiming an old/unverified account must remove the pre-registered
        // attacker's password, tokens and sessions while keeping its user ID.
        row[6] = Number(row[6] || 0) + 1;
        if (!row[10] || row[11] !== PASSWORD_SCHEME) { row[2] = ""; row[3] = ""; row[11] = ""; }
      }
    }
    row[5] = subject;
    row[7] = ""; row[8] = ""; row[12] = "";
    row[10] = row[10] || new Date().toISOString();
    writeUser_(sheet, index, row);
    return makeSession_(String(row[0]), String(row[1]), row[6], rememberMe);
  });
}

function forgotPassword_(email) {
  const normalized = cleanEmail_(email);
  const generic = { message: "Nếu email đã đăng ký, bạn sẽ nhận được liên kết đặt lại mật khẩu. Vui lòng kiểm tra cả thư rác." };
  appUrl_();
  return withSecurityLock_(() => {
    const sheet = usersSheet_(), rows = userRows_();
    const index = rows.findIndex((row, i) => i > 0 && String(row[1]).toLowerCase() === normalized);
    if (index > 0) sendAccountLink_(sheet, index, rows[index], "reset");
    return generic;
  });
}

function consumeAccountLink_(token, password, purpose) {
  const value = String(token || "");
  if (!/^[0-9a-f-]{72}$/i.test(value)) throw new Error("Liên kết không hợp lệ hoặc đã hết hạn.");
  passwordValue_(password);
  return withSecurityLock_(() => {
    const sheet = usersSheet_(), rows = userRows_(), digest = resetDigest_(value);
    const index = rows.findIndex((row, i) => i > 0 && row[12] === purpose && equalSecret_(row[7], digest) && Number(row[8]) > Date.now());
    if (index < 0) throw new Error("Liên kết không hợp lệ hoặc đã hết hạn. Hãy yêu cầu liên kết mới.");
    const row = userRow_(rows[index]);
    row[2] = ""; row[3] = hashPassword_(password); row[6] = Number(row[6] || 0) + 1;
    row[7] = ""; row[8] = ""; row[10] = row[10] || new Date().toISOString(); row[11] = PASSWORD_SCHEME; row[12] = "";
    writeUser_(sheet, index, row);
    return { message: "Đã xác minh email và lưu mật khẩu mới. Vui lòng đăng nhập lại." };
  });
}

function verifyEmail_(token, password) { return consumeAccountLink_(token, password, "verify"); }
function resetPassword_(token, password) { return consumeAccountLink_(token, password, "reset"); }

// Run manually as the deployment owner to request/check external_request.
// Only downloads Google's public signing keys; sends no account data or email.
function authorizeGoogleSignIn() {
  const response = UrlFetchApp.fetch("https://www.googleapis.com/oauth2/v3/certs", { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error("Chưa kiểm tra được kết nối Google. Vui lòng thử lại.");
  console.log("Đã cấp quyền kết nối Google cho Apps Script.");
}

// Run manually in the Apps Script editor after setup. Sends no email and does
// not alter spreadsheet rows; verifies the actual Apps Script V8 bcrypt runtime.
function securitySelfTest() {
  securityReady_();
  const started = Date.now();
  const sample = "self-test-only-passphrase";
  const hash = hashPassword_(sample);
  if (!ExpenseBcrypt.compareSync(sample, hash) || ExpenseBcrypt.compareSync("wrong-passphrase", hash)) throw new Error("bcrypt self-test failed.");
  const result = { securityVersion: SECURITY_SCHEMA, bcryptCost: BCRYPT_COST, passed: true, elapsedMs: Date.now() - started };
  console.log(JSON.stringify(result));
  return result;
}
