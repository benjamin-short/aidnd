import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  root: "src/web",
  publicDir: "public",
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    allowedHosts: ["dnd.dungeonsofparadisia.com", "localhost", "127.0.0.1"],
    proxy: {
      // Only HTTP API routes — do not swallow /api.ts module imports
      "^/api/": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
});
