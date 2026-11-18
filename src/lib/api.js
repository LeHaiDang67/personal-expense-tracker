const SCRIPT_URL = import.meta.env.VITE_GOOGLE_SCRIPT_URL;
const API_TOKEN = import.meta.env.VITE_API_TOKEN;
const SESSION_KEY = "expense_session_v3";

export function getSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || null; } catch { return null; }
}
function saveSession(data) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ session: data.session, email: data.email }));
}
export function logout() {
  try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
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
 * We therefore re-read the sheet after posting to confirm the resulting state.
 */
async function post(payload) {
  ensureConfig();
  await fetch(SCRIPT_URL, {
    method: "POST",
    mode: "no-cors",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, token: API_TOKEN, session: sessionToken() })
  });
  // Allow Apps Script to finish the spreadsheet write before the next JSONP read.
  await new Promise(resolve => setTimeout(resolve, 900));
  return getTransactions();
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
  const data = await jsonp({ action: "login", token: API_TOKEN, email, password });
  saveSession(data);
  return data;
}

export async function register(email, password) {
  ensureConfig();
  const data = await jsonp({ action: "register", token: API_TOKEN, email, password });
  saveSession(data);
  return data;
}
