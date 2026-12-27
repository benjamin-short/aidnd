import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  root: "src/web",
  publicDir: "public",
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
    rollupOptions: {
      // Two entries from one codebase: the game (/) and the dedicated
      // world-builder editor (/editor.html). The editor's heavy deps
      // (MapBuilder, Phaser, SpriteStudio) are lazy chunks, so the game
      // bundle never loads them for players.
      input: {
        main: "index.html",
        editor: "editor.html",
      },
    },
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
