import { defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

/** WEGO_ENGINE=rust resolves the engine's own package imports through the `wego-rust` condition (native modules). */
const conditions = process.env.WEGO_ENGINE === "rust" ? ["wego-rust", ...defaultServerConditions] : [...defaultServerConditions];

export default defineConfig({
  ssr: { resolve: { conditions } },
  test: {
    include: ["tests/**/*.test.ts"],
    // Every test boots a server against its own temporary database; run them one at a time.
    maxWorkers: 1,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
