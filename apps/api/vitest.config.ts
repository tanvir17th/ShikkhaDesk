import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // SWC emits decorator metadata, which Nest's DI needs (esbuild does not).
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // Creates a throwaway database and exports its URLs + .env.test into process.env.
    globalSetup: ["test/global-setup.ts"],
    // Integration tests share one seeded database.
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
