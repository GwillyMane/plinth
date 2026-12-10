#!/usr/bin/env node
/**
 * Plinth MCP Server CLI
 *
 * Run with: npx plinth-mcp
 * Or: pnpm --filter @plinth/mcp start
 */

import { runServer } from "./index.js";

runServer().catch((err) => {
  console.error("Server error:", err);
  process.exit(1);
});
