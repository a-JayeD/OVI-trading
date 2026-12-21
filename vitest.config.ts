import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(process.cwd(), "src") },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    // Each worker runs an embedded (WASM) Postgres. One worker is the reliable
    // default on a developer machine; CI can raise it with --maxWorkers.
    maxWorkers: 1,
  },
});
