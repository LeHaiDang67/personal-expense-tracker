let currentSession = null;
let restoreRequest = null;

// Remove old persisted bearer tokens. HttpOnly cookies are managed by the server.
try { localStorage.removeItem("expense_session_v3"); } catch { /* unavailable storage */ }

export function getSession() {
  if (currentSession?.expiresAt <= Date.now()) currentSession = null;
  return currentSession;
}
export function clearSession() { currentSession = null; }
function saveSession(data) { currentSession = { email: data.email, expiresAt: data.expiresAt }; }

async function request(payload, method = "POST") {
  const response = await fetch(method === "GET" ? "/api/expense?action=session" : "/api/expense", {
    method, credentials: "same-origin", cache: "no-store",
    ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) } : {})
  });
  let data;
  try { data = await response.json(); }
  catch { throw new Error("Không đọc được phản hồi máy chủ. Vui lòng tải lại trang hoặc thử lại."); }
  if (!response.ok || !data?.ok) {
    const error = new Error(data?.error || "Không thực hiện được thao tác.");
    error.code = data?.code;
    if (error.code === "UNAUTH") clearSession();
    throw error;
  }
  return data.result;
}

export async function restoreSession() {
  if (!restoreRequest) {
    restoreRequest = request(null, "GET").then(data => { saveSession(data); return getSession(); })
      .catch(error => { if (error.code === "UNAUTH") return null; throw error; })
      .finally(() => { restoreRequest = null; });
  }
  return restoreRequest;
}

export async function logout() {
  await request({ action: "logout" });
  clearSession();
}
export async function getTransactions() { return (await request({ action: "list" })).transactions || []; }
export async function getDashboardData() {
  const data = await request({ action: "list" });
  if (!Array.isArray(data.categories)) throw new Error("API chưa hỗ trợ tải danh mục. Vui lòng cập nhật và triển khai phiên bản Apps Script mới.");
  return { transactions: data.transactions || [], categories: data.categories };
}
export async function addTransaction(transaction) { return request({ action: "create", transaction }); }
export async function updateTransaction(transaction) { return request({ action: "update", transaction }); }
export async function deleteTransaction(id) { return request({ action: "delete", id }); }
export async function getHealth() { return request({ action: "health" }); }
export async function login(email, password, rememberMe = false) {
  const data = await request({ action: "login", email, password, rememberMe });
  saveSession(data); return data;
}
export async function loginWithGoogle(credential, rememberMe = false) {
  const data = await request({ action: "googleLogin", credential, rememberMe });
  saveSession(data); return data;
}
export async function register(email) { return request({ action: "register", email }); }
export async function requestPasswordReset(email) { return request({ action: "forgotPassword", email }); }
export async function verifyEmail(verifyToken, password) {
  const data = await request({ action: "verifyEmail", verifyToken, password });
  clearSession(); return data;
}
export async function resetPassword(resetToken, password) {
  const data = await request({ action: "resetPassword", resetToken, password });
  clearSession(); return data;
}
