const SCRIPT_URL = import.meta.env.VITE_GOOGLE_SCRIPT_URL;
const API_TOKEN = import.meta.env.VITE_API_TOKEN;
let currentSession = null;

// Remove credentials persisted by older versions. New sessions live in memory
// only, so a page reload requires signing in again.
try { localStorage.removeItem("expense_session_v3"); } catch { /* unavailable storage */ }

export function getSession() {
  if (currentSession?.expiresAt && currentSession.expiresAt <= Date.now()) currentSession = null;
  return currentSession;
}
function saveSession(data) {
  currentSession = { session: data.session, email: data.email, expiresAt: data.expiresAt };
}
export function clearSession() { currentSession = null; }

export async function logout() {
  if (getSession()) {
    try { await post({ action: "logout" }); }
    catch (error) { if (error.code !== "UNAUTH") throw error; }
  }
  clearSession();
}
const sessionToken = () => getSession()?.session || "";

function ensureConfig() {
  if (!SCRIPT_URL || SCRIPT_URL.includes("REPLACE_WITH")) {
    throw new Error("Bạn chưa cấu hình VITE_GOOGLE_SCRIPT_URL trong file .env.");
  }
  if (!API_TOKEN || API_TOKEN.startsWith("replace-with")) {
    throw new Error("Bạn chưa cấu hình VITE_API_TOKEN trong file .env.");
  }
}

/**
 * Read requests use JSONP to avoid browser CORS restrictions on Apps Script.
 * The server must return: callbackName({...})
 */
function jsonp(params) {
  return new Promise((resolve, reject) => {
    const callbackName = `__expense_jsonp_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    const url = new URL(SCRIPT_URL);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
    url.searchParams.set("callback", callbackName);

    let finished = false;
    const cleanup = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      delete window[callbackName];
      script.remove();
    };

    window[callbackName] = (data) => {
      cleanup();
      if (data?.ok) resolve(data);
      else {
        const err = new Error(data?.error || "Không thể đọc dữ liệu từ Google Sheets.");
        err.code = data?.code;
        reject(err);
      }
    };
    script.onerror = () => {
      cleanup();
      reject(new Error("Không thể kết nối Google Apps Script. Kiểm tra URL và quyền deploy."));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Kết nối Google Sheets quá thời gian chờ."));
    }, 20000);
    script.src = url.toString();
    document.body.appendChild(script);
  });
}

/**
 * Writes use a simple text/plain POST in no-cors mode to avoid preflight.
 * Apps Script ContentService responses are opaque cross-origin responses.
 * A small JSONP receipt confirms the write, without downloading the entire sheet.
 */
async function post(payload) {
  ensureConfig();
  const requestId = crypto.randomUUID();
  await fetch(SCRIPT_URL, {
    method: "POST",
    mode: "no-cors",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, requestId, token: API_TOKEN, session: sessionToken() })
  });
  for (let attempt = 0; attempt < 4; attempt++) {
    const receipt = await jsonp({ action: "receipt", token: API_TOKEN, requestId });
    if (!receipt.pending) return receipt.result;
    await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
  }
  throw new Error("Chưa nhận được xác nhận từ máy chủ. Hãy làm mới để kiểm tra trước khi thử lại.");
}

export async function getTransactions() {
  ensureConfig();
  const result = await jsonp({ action: "list", token: API_TOKEN, session: sessionToken() });
  return result.transactions || [];
}

export async function addTransaction(transaction) {
  return post({ action: "create", transaction });
}

export async function updateTransaction(transaction) {
  return post({ action: "update", transaction });
}

export async function deleteTransaction(id) {
  return post({ action: "delete", id });
}

export async function getHealth() {
  ensureConfig();
  return jsonp({ action: "health", token: API_TOKEN });
}

export async function login(email, password) {
  ensureConfig();
  const data = await post({ action: "login", email, password });
  saveSession(data);
  return data;
}

export async function register(email) { return post({ action: "register", email }); }
export async function verifyEmail(verifyToken, password) { return post({ action: "verifyEmail", verifyToken, password }); }

export async function loginWithGoogle(credential) {
  const data = await post({ action: "googleLogin", credential });
  saveSession(data);
  return data;
}

export const requestPasswordReset = email => post({ action: "forgotPassword", email });
export const resetPassword = (resetToken, password) => post({ action: "resetPassword", resetToken, password });
