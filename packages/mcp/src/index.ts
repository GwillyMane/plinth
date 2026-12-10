/**
 * @plinth/mcp - MCP stdio server for Plinth
 * 
 * Exposes Plinth functionality via Model Context Protocol over stdio.
 */

/** MCP server configuration */
export interface McpServerConfig {
  name: string;
  version: string;
}

/** Default server configuration */
export const defaultConfig: McpServerConfig = {
  name: "plinth",
  version: "0.0.1",
};

/** Tool definition for MCP */
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** Placeholder tool definitions - will be expanded */
export const tools: ToolDefinition[] = [
  {
    name: "plinth_status",
    description: "Get the current status of the Plinth document",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
];
