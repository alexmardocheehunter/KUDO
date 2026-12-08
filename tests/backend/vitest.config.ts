import { defineConfig } from "vitest/config";
import path from "node:path";

// Tests du back-end : logique SQL (PGlite = Postgres embarqué) + Route Handlers.
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "../../src") },
  },
  test: {
    root: path.resolve(__dirname, "../.."),
    include: ["tests/backend/**/*.test.ts"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // PGlite est gourmand : un fichier à la fois évite les dépassements de mémoire.
    fileParallelism: false,
  },
});
