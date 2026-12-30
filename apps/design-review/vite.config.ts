/**
 * The page's build, and its dev server. `npm run dev` serves the page with hot reload at 5173 and
 * sends `/api` to the server on 3001 (`PORT=3001 npm start`); the built page is served by that
 * server itself at 5173. The page is opened at exactly http://localhost:5173, the one Origin the
 * server takes a change from. The same shape as apps/ledger-demo/vite.config.ts.
 */
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: { port: 5173, strictPort: true, proxy: { "/api": "http://127.0.0.1:3001" } },
});
