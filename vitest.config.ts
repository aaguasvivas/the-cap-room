import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
      // Next.js swaps this marker for an empty module on the server. Tests run on the server side too.
      "server-only": path.resolve(__dirname, "node_modules/server-only/empty.js"),
    },
  },
  test: {
    include: [
      "engine/__tests__/**/*.test.ts",
      "lib/**/__tests__/**/*.test.ts",
      "evals/__tests__/**/*.test.ts",
    ],
    environment: "node",
  },
});
