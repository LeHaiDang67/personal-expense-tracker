// Optional browser fixture. Only serves local, disposable data.
// Run with: node tests/mock-server.mjs
// Then run Vite with VITE_GOOGLE_SCRIPT_URL=http://127.0.0.1:5180
// and VITE_API_TOKEN=local-test-token. Never use production credentials here.
import http from "node:http";
import { backend } from "./helpers/backend.mjs";

const app = backend();
const user = app.post({ action: "register", email: "demo@example.com", password: "demo-password" }).result;
const date = new Date().toISOString().slice(0, 10);
for (const tx of [
  { amount: 35000, category: "Ăn uống", note: "Ăn trưa", type: "expense" },
  { amount: 1250000, category: "Mua sắm", note: "Ghi chú dài để kiểm tra giao diện trên màn hình điện thoại iPhone", type: "expense" },
  { amount: 25000000, category: "Lương", note: "Lương tháng", type: "income" }
]) app.post({ action: "create", session: user.session, transaction: { ...tx, date } });

http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    if (payload.token !== "local-test-token") { res.writeHead(403).end(); return; }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(app.post({ ...payload, token: app.token })));
  } else {
    const params = Object.fromEntries(new URL(req.url, "http://127.0.0.1:5180").searchParams);
    if (params.token !== "local-test-token") { res.writeHead(403).end(); return; }
    res.setHeader("Content-Type", "application/javascript");
    res.end(app.get({ ...params, token: app.token }));
  }
}).listen(5180, "127.0.0.1", () => console.log("Local test API on http://127.0.0.1:5180"));
