import { describe, it, expect } from "vitest";
import { defaultConfig, tools } from "./index.js";

describe("@plinth/mcp", () => {
  it("has default configuration", () => {
    expect(defaultConfig.name).toBe("plinth");
    expect(defaultConfig.version).toBe("0.0.1");
  });

  it("has at least one tool defined", () => {
    expect(tools.length).toBeGreaterThan(0);
  });

  it("tools have required properties", () => {
    for (const tool of tools) {
      expect(tool.name).toBeDefined();
      expect(tool.description).toBeDefined();
      expect(tool.inputSchema).toBeDefined();
    }
  });
});
