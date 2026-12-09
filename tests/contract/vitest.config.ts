import { defineConfig } from "vitest/config";
import path from "node:path";

// Cohérence front ↔ back : les données simulées du front doivent respecter les schémas du contrat
// que le back valide sur ses vraies réponses (src/lib/contracts/schemas.ts).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "../../src") } },
  test: {
    root: path.resolve(__dirname, "../.."),
    include: ["tests/contract/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
  },
});
