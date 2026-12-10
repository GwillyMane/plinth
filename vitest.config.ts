import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: false,
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts"],
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/spike-*.test.ts", // Spike tests are run in dedicated CI jobs
      "**/render-check.test.ts", // Requires Playwright - runs in spike-render job
    ],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
