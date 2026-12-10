import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: false,
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts"],
    exclude: [],
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
