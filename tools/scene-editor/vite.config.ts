import { defineConfig } from "vite";

export default defineConfig({
  root: __dirname,
  server: { port: 5174, strictPort: true },
  build: { outDir: "dist" },
});
