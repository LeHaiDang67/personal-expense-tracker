import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { createExpenseHandler } from "./server/expense-handler.js";

export default defineConfig(({ mode }) => ({
  plugins: [react(), {
    name: "local-expense-api",
    configureServer(server) {
      const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
      server.middlewares.use("/api/expense", createExpenseHandler({ getEnv: () => env }));
    }
  }],
  server: { host: "0.0.0.0", port: 5173 }
}));
