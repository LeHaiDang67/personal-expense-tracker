import { randomUUID } from "node:crypto";

const REMEMBER_SECONDS = 7 * 24 * 3600;
const AUTH_ACTIONS = new Set(["login", "googleLogin"]);
const PRIVATE_ACTIONS = new Set(["list", "create", "update", "delete", "session", "logout"]);
const FIELDS = {
  login: ["email", "password", "rememberMe"], googleLogin: ["credential", "rememberMe"],
  register: ["email"], verifyEmail: ["verifyToken", "password"],
  forgotPassword: ["email"], resetPassword: ["resetToken", "password"],
  list: [], create: ["transaction"], update: ["transaction"], delete: ["id"],
  session: [], logout: [], health: []
};

function failure(message, code, status) { return Object.assign(new Error(message), { code, status }); }

function cookieSettings(req, env) {
  const host = String(req.headers.host || "").toLowerCase();
  if (!/^[a-z0-9.-]+(?::\d+)?$/.test(host)) throw failure("Địa chỉ web không hợp lệ.", "ORIGIN", 403);
  const local = !env.VERCEL && /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(host);
  return { origin: `${local ? "http" : "https"}://${host}`, secure: !local, name: local ? "expense_session_dev" : "__Host-expense_session" };
}

function sessionCookie(req, name) {
  const values = String(req.headers.cookie || "").split(";").map(part => part.trim()).filter(part => part.startsWith(name + "="));
  if (values.length !== 1) return "";
  try {
    const value = decodeURIComponent(values[0].slice(name.length + 1));
    return /^[a-zA-Z0-9.-]{1,512}$/.test(value) ? value : "";
  } catch { return ""; }
}

function setSessionCookie(res, settings, value, maxAge) {
  let cookie = `${settings.name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict`;
  if (settings.secure) cookie += "; Secure";
  if (maxAge !== undefined) cookie += `; Max-Age=${maxAge}`;
  if (maxAge === 0) cookie += "; Expires=Thu, 01 Jan 1970 00:00:00 GMT";
  res.setHeader("Set-Cookie", cookie);
}

function send(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(value));
}

async function requestBody(req) {
  let value = req.body;
  if (value === undefined) {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (Buffer.byteLength(raw) > 20000) throw failure("Yêu cầu quá lớn.", "BAD_REQUEST", 413);
    }
    value = raw;
  }
  if (typeof value === "string" || Buffer.isBuffer(value)) {
    try { value = JSON.parse(String(value)); } catch { throw failure("Yêu cầu không hợp lệ.", "BAD_REQUEST", 400); }
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || Buffer.byteLength(JSON.stringify(value)) > 20000) throw failure("Yêu cầu không hợp lệ.", "BAD_REQUEST", 400);
  return value;
}

// Same-origin backend: the browser receives only account metadata, never the
// Apps Script bearer token. No additional session secret or database is needed.
export function createExpenseHandler({ getEnv = () => process.env, fetchImpl = (...args) => fetch(...args), now = () => Date.now() } = {}) {
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("Vary", "Cookie, Origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    let settings, action;
    try {
      const env = getEnv();
      settings = cookieSettings(req, env);
      if (req.headers["sec-fetch-site"] === "cross-site") throw failure("Yêu cầu khác nguồn bị từ chối.", "ORIGIN", 403);
      let input;
      if (req.method === "GET") {
        action = new URL(req.url, settings.origin).searchParams.get("action");
        if (action !== "session") throw failure("Chỉ hỗ trợ khôi phục phiên qua GET.", "METHOD", 405);
        input = { action };
      } else if (req.method === "POST") {
        if (req.headers.origin !== settings.origin) throw failure("Nguồn yêu cầu không hợp lệ.", "ORIGIN", 403);
        if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers["content-type"] || ""))) throw failure("Yêu cầu phải là JSON.", "BAD_REQUEST", 415);
        input = await requestBody(req);
        action = input.action;
      } else throw failure("Phương thức không được hỗ trợ.", "METHOD", 405);
      if (!Object.hasOwn(FIELDS, action)) throw failure("Thao tác không được hỗ trợ.", "BAD_REQUEST", 400);
      const session = sessionCookie(req, settings.name);
      if (PRIVATE_ACTIONS.has(action) && !session) {
        setSessionCookie(res, settings, "", 0);
        if (action === "logout") return send(res, 200, { ok: true, result: {} });
        throw failure("Vui lòng đăng nhập lại.", "UNAUTH", 401);
      }
      const scriptUrl = env.GOOGLE_SCRIPT_URL || env.VITE_GOOGLE_SCRIPT_URL;
      const token = env.API_TOKEN || env.VITE_API_TOKEN;
      if (!scriptUrl || !token) throw failure("Máy chủ chưa cấu hình kết nối dữ liệu.", "CONFIG", 503);
      const destination = new URL(scriptUrl);
      const allowedLocal = !env.VERCEL && destination.protocol === "http:" && ["127.0.0.1", "localhost"].includes(destination.hostname);
      if (!allowedLocal && (destination.protocol !== "https:" || destination.hostname !== "script.google.com" || !destination.pathname.endsWith("/exec"))) throw failure("URL máy chủ dữ liệu không hợp lệ.", "CONFIG", 503);
      const payload = { action, requestId: randomUUID(), token, session };
      for (const field of FIELDS[action]) if (Object.hasOwn(input, field)) payload[field] = input[field];
      let data;
      try {
        const response = await fetchImpl(destination.toString(), {
          method: "POST", redirect: "follow", headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(payload), signal: AbortSignal.timeout(25000)
        });
        if (!response.ok) throw new Error("Upstream HTTP error");
        data = await response.json();
      } catch { throw failure("Chưa nhận được phản hồi từ máy chủ. Vui lòng thử lại.", "NETWORK", 503); }
      if (!data?.ok) {
        if (data?.code === "UNAUTH" && PRIVATE_ACTIONS.has(action)) {
          setSessionCookie(res, settings, "", 0);
          if (action === "logout") return send(res, 200, { ok: true, result: {} });
        }
        throw failure(data?.error || "Không thực hiện được thao tác.", data?.code || "API_ERROR", data?.code === "UNAUTH" ? 401 : data?.code === "RATE_LIMIT" ? 429 : 400);
      }
      const result = data.result || {};
      if (AUTH_ACTIONS.has(action)) {
        const seconds = Math.floor((Number(result.expiresAt) - now()) / 1000);
        const remember = input.rememberMe === true;
        if (!/^[a-zA-Z0-9.-]{1,512}$/.test(String(result.session || "")) || !result.email || seconds <= 0 || seconds > REMEMBER_SECONDS || (remember && result.rememberMe !== true)) {
          throw failure("API cần được cập nhật để hỗ trợ phiên đăng nhập mới.", "UPGRADE_REQUIRED", 503);
        }
        setSessionCookie(res, settings, result.session, remember ? seconds : undefined);
        return send(res, 200, { ok: true, result: { email: result.email, expiresAt: result.expiresAt } });
      }
      if (["logout", "resetPassword", "verifyEmail"].includes(action)) setSessionCookie(res, settings, "", 0);
      if (action === "session") return send(res, 200, { ok: true, result: { email: result.email, expiresAt: result.expiresAt } });
      return send(res, 200, { ok: true, result });
    } catch (error) {
      return send(res, error.status || 500, { ok: false, error: error.status ? error.message : "Máy chủ gặp lỗi. Vui lòng thử lại.", code: error.code || "SERVER_ERROR" });
    }
  };
}
