/**
 * Real MCP Client Smoke Test
 *
 * Uses @modelcontextprotocol/sdk Client with StdioClientTransport
 * to spawn the built stdio server as a child process and exercise
 * all 5 tools.
 */

import { describe, it, expect, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { type ChildProcess } from "child_process";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const serverEntry = resolve(__dirname, "cli.ts");

// Find tsx executable in node_modules
const workspaceRoot = resolve(__dirname, "../../..");
const tsxPath = resolve(workspaceRoot, "node_modules/.bin/tsx");

interface TextContent {
  type: "text";
  text: string;
}

interface ContentItem {
  type: string;
  text?: string;
}

describe("Real MCP Client Smoke Test", () => {
  let transport: StdioClientTransport | undefined;
  let client: Client | undefined;
  let serverProcess: ChildProcess | undefined;

  afterEach(async () => {
    if (client) {
      try {
        await client.close();
      } catch {
        // Ignore errors during cleanup
      }
      client = undefined;
    }
    if (transport) {
      try {
        await transport.close();
      } catch {
        // Ignore errors during cleanup
      }
      transport = undefined;
    }
    if (serverProcess && !serverProcess.killed) {
      serverProcess.kill("SIGTERM");
      serverProcess = undefined;
    }
  });

  it("connects to server via stdio and lists 5 tools", async () => {
    transport = new StdioClientTransport({
      command: tsxPath,
      args: [serverEntry],
      env: process.env as Record<string, string>,
    });

    client = new Client(
      {
        name: "test-client",
        version: "0.0.1",
      },
      {
        capabilities: {},
      }
    );

    await client.connect(transport);

    const result = await client.listTools();
    
    expect(result.tools).toBeDefined();
    expect(result.tools.length).toBe(6);
    
    const toolNames = result.tools.map(t => t.name).sort();
    expect(toolNames).toEqual([
      "studio_export",
      "studio_query",
      "studio_render",
      "studio_reset",
      "studio_run",
      "studio_verify",
    ]);
  }, 30000);

  it("calls all 6 tools successfully", async () => {
    transport = new StdioClientTransport({
      command: tsxPath,
      args: [serverEntry],
      env: process.env as Record<string, string>,
    });

    client = new Client(
      {
        name: "test-client",
        version: "0.0.1",
      },
      {
        capabilities: {},
      }
    );

    await client.connect(transport);

    // 1. studio_run - create a box
    const runResult = await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [
          {
            id: "c0000001-0000-0000-0000-000000000001",
            seq: 0,
            ts: Date.now(),
            source: "agent",
            type: "create_box",
            entityId: "e0000001-0000-0000-0000-000000000001",
            size: [2, 1, 1],
            center: [0, 0.5, 0],
            name: "foundation",
          },
        ],
      },
    });
    const runContent = runResult.content as ContentItem[];
    expect(runContent).toBeDefined();
    expect(runContent.length).toBeGreaterThan(0);
    const runItem = runContent[0]!;
    expect(runItem.type).toBe("text");
    expect(runItem.text).toBeDefined();
    const runJson = JSON.parse(runItem.text!);
    if (!runJson.success) {
      console.error("studio_run failed:", JSON.stringify(runJson, null, 2));
    }
    expect(runJson.success).toBe(true);
    expect(runJson.executed).toBe(1);

    // 2. studio_query - query document state (list all entities)
    const queryResult = await client.callTool({
      name: "studio_query",
      arguments: {
        queries: [
          {
            type: "list_entities",
          },
        ],
      },
    });
    const queryContent = queryResult.content as ContentItem[];
    expect(queryContent).toBeDefined();
    const queryItem = queryContent[0]!;
    expect(queryItem.type).toBe("text");
    expect(queryItem.text).toBeDefined();
    const queryJson = JSON.parse(queryItem.text!);
    expect(queryJson.entities).toBeDefined();
    expect(queryJson.entities.length).toBe(1);

    // 3. studio_verify - run verification
    const verifyResult = await client.callTool({
      name: "studio_verify",
      arguments: {},
    });
    const verifyContent = verifyResult.content as ContentItem[];
    expect(verifyContent).toBeDefined();
    const verifyItem = verifyContent[0]!;
    expect(verifyItem.type).toBe("text");
    expect(verifyItem.text).toBeDefined();
    const verifyJson = JSON.parse(verifyItem.text!);
    expect(verifyJson.passed).toBe(true);
    // Info-level findings (like missing names) are OK, just no errors
    const errorFindings = verifyJson.findings.filter(
      (f: { severity: string }) => f.severity === "error"
    );
    expect(errorFindings).toEqual([]);

    // 4. studio_reset - reset document to empty state
    const resetResult = await client.callTool({
      name: "studio_reset",
      arguments: {},
    });
    const resetContent = resetResult.content as ContentItem[];
    expect(resetContent).toBeDefined();
    const resetItem = resetContent[0]!;
    expect(resetItem.type).toBe("text");
    expect(resetItem.text).toBeDefined();
    const resetJson = JSON.parse(resetItem.text!);
    expect(resetJson.success).toBe(true);

    // Recreate box for render/export tests
    await client.callTool({
      name: "studio_run",
      arguments: {
        commands: [
          {
            id: "c0000001-0000-0000-0000-000000000002",
            seq: 1,
            ts: Date.now(),
            source: "agent",
            type: "create_box",
            entityId: "e0000001-0000-0000-0000-000000000002",
            size: [2, 1, 1],
            center: [0, 0.5, 0],
            name: "foundation",
          },
        ],
      },
    });

    // 5. studio_render - render (may fail without browser but should not error)
    const renderResult = await client.callTool({
      name: "studio_render",
      arguments: {
        highlightIssues: false,
      },
    });
    const renderContent = renderResult.content as ContentItem[];
    expect(renderContent).toBeDefined();
    // May be an error if Playwright isn't available, but should still respond

    // 6. studio_export - export to GLB
    const exportResult = await client.callTool({
      name: "studio_export",
      arguments: {
        format: "glb",
      },
    });
    const exportContent = exportResult.content as ContentItem[];
    expect(exportContent).toBeDefined();
    const exportItem = exportContent[0]!;
    expect(exportItem.type).toBe("text");
    expect(exportItem.text).toBeDefined();
    const exportJson = JSON.parse(exportItem.text!);
    expect(exportJson.byteLength).toBeGreaterThan(0);
    expect(exportJson.hash).toBeDefined();
    expect(exportJson.format).toBe("glb");
  }, 60000);
});
