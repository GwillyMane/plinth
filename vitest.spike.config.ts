import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: false,
    include: ["packages/**/spike-*.test.ts"],
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
