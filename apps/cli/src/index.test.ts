import { describe, it, expect } from "vitest";
import { commands, getCommand } from "./index.js";

describe("@plinth/cli", () => {
  it("has commands defined", () => {
    expect(commands.length).toBeGreaterThan(0);
  });

  it("finds command by name", () => {
    const cmd = getCommand("version");
    expect(cmd).toBeDefined();
    expect(cmd?.name).toBe("version");
  });

  it("returns undefined for unknown command", () => {
    const cmd = getCommand("nonexistent");
    expect(cmd).toBeUndefined();
  });

  it("version command returns 0", async () => {
    const cmd = getCommand("version");
    const result = await cmd?.run([]);
    expect(result).toBe(0);
  });
});
