/**
 * @plinth/mcp - MCP stdio server for Plinth
 *
 * Exposes Plinth functionality via Model Context Protocol over stdio.
 *
 * Tools:
 * - studio_run: Execute commands that modify the document
 * - studio_query: Query document state
 * - studio_verify: Run verification checks
 * - studio_render: Render 2x2 contact sheet with front/right/top ortho + perspective
 * - studio_export: Export to file formats
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";

import { Document } from "@plinth/core";
import {
  Command,
  StudioRunInput,
  StudioQueryInput,
  StudioVerifyInput,
  StudioExportInput,
  getJsonSchemas,
} from "@plinth/schema";
import {
  verifyDocument,
  type CheckConfig,
  type BooleanContext,
  type NamesContext,
} from "@plinth/verify";
import { exportToGlb, type GlbExportOptions } from "@plinth/export";
import { renderContactSheet, type RenderEntity } from "@plinth/render";

// =============================================================================
// Server State
// =============================================================================

/** Global document instance */
let document = new Document();

/** Entity names for name checking */
const entityNames = new Map<string, string>();

/** Boolean operation contexts for verification */
const booleanContexts: BooleanContext[] = [];

// =============================================================================
// Tool Definitions
// =============================================================================

const schemas = getJsonSchemas();

const TOOLS: Tool[] = [
  {
    name: "studio_run",
    description:
      "Execute one or more commands that modify the Plinth document. " +
      "Commands include creating primitives (box, sphere, cylinder, cone, torus), " +
      "transforms (translate, rotate, scale), boolean operations (union, subtract, intersect), " +
      "organization (delete, clone, group, ungroup), " +
      "parameters (set_param, delete_param for parametric modeling), " +
      "constraints (set_constraint with attach/align/center_on/distance, remove_constraint), " +
      "parenting (set_parent, clear_parent), and naming (set_name). " +
      "When set_param is called, all constraints are automatically resolved in topological order.",
    inputSchema: schemas.studio_run.input as Tool["inputSchema"],
  },
  {
    name: "studio_query",
    description:
      "Query the current state of the Plinth document without modifying it. " +
      "Queries include getting entity details, listing entities, getting bounds, " +
      "volume, surface area, parameters (get_param, list_params), and constraints (get_constraints).",
    inputSchema: schemas.studio_query.input as Tool["inputSchema"],
  },
  {
    name: "studio_verify",
    description:
      "Run verification checks on the document to find issues. " +
      "Checks include manifold, degenerate triangles, floating entities, " +
      "contact gaps, interpenetration, scale, ground penetration, " +
      "boolean no-ops, and naming issues.",
    inputSchema: schemas.studio_verify.input as Tool["inputSchema"],
  },
  {
    name: "studio_render",
    description:
      "Render a 1024x1024 2x2 contact sheet showing front, right, top ortho views plus a " +
      "perspective at 35° FOV, 45° azimuth, 30° elevation. Each tile shows entity labels. " +
      "Set highlightIssues=true to tint entities that have verification findings in red. " +
      "Returns a base64 PNG image, the file path, and size in KB.",
    inputSchema: schemas.studio_render.input as Tool["inputSchema"],
  },
  {
    name: "studio_export",
    description:
      "Export the document to a file format (GLB, glTF, STL, etc.). " +
      "Returns the exported data hash and byte length.",
    inputSchema: schemas.studio_export.input as Tool["inputSchema"],
  },
  {
    name: "studio_reset",
    description:
      "Reset the document to empty state, clearing all entities and boolean contexts. " +
      "Use this to start fresh for a new scene.",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
];

// =============================================================================
// Tool Handlers
// =============================================================================

interface StudioRunResult {
  success: boolean;
  executed: number;
  logHash: string;
  geoHash: string;
  errors?: Array<{ commandId: string; message: string }>;
}

function handleStudioRun(input: unknown): StudioRunResult {
  const parsed = StudioRunInput.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      executed: 0,
      logHash: document.logHash,
      geoHash: document.geoHash,
      errors: [{ commandId: "", message: `Invalid input: ${parsed.error.message}` }],
    };
  }

  const { commands } = parsed.data;
  const errors: Array<{ commandId: string; message: string }> = [];
  let executed = 0;

  for (const command of commands) {
    try {
      document.apply(command);
      executed++;

      if (
        command.type === "boolean_subtract" ||
        command.type === "boolean_union" ||
        command.type === "boolean_intersect"
      ) {
        booleanContexts.push({
          targetId:
            command.type === "boolean_subtract"
              ? command.target
              : command.operands[0]!,
          toolIds:
            command.type === "boolean_subtract"
              ? command.tools
              : command.operands.slice(1),
          resultId: command.entityId,
          operation:
            command.type === "boolean_subtract"
              ? "subtract"
              : command.type === "boolean_union"
                ? "union"
                : "intersect",
        });
      }

      if (command.type === "set_name") {
        entityNames.set(command.entityId, command.name);
      }

      // Store names from create commands that have a name field
      if (
        command.type === "create_box" ||
        command.type === "create_sphere" ||
        command.type === "create_cylinder" ||
        command.type === "create_cone" ||
        command.type === "create_torus"
      ) {
        const name = (command as { name?: string }).name;
        if (name) {
          entityNames.set(command.entityId, name);
        }
      }

      if (command.type === "delete") {
        for (const id of command.entityIds) {
          entityNames.delete(id);
        }
      }
    } catch (err) {
      errors.push({
        commandId: command.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    success: errors.length === 0,
    executed,
    logHash: document.logHash,
    geoHash: document.geoHash,
    errors: errors.length > 0 ? errors : undefined,
  };
}

interface EntityInfo {
  id: string;
  type: string;
  position: [number, number, number];
  bounds?: {
    min: [number, number, number];
    max: [number, number, number];
  };
}

interface StudioQueryResult {
  entities?: EntityInfo[];
  entity?: EntityInfo;
  bounds?: {
    min: [number, number, number];
    max: [number, number, number];
  };
  volume?: number;
  surfaceArea?: number;
  param?: { name: string; value: number };
  params?: Array<{ name: string; value: number }>;
  constraints?: Array<{ parentId: string; constraint: { type: string } }>;
}

async function handleStudioQuery(input: unknown): Promise<StudioQueryResult> {
  const parsed = StudioQueryInput.safeParse(input);
  if (!parsed.success) {
    return {};
  }

  // Evaluate pending geometry before querying
  await document.evaluate();

  const { queries } = parsed.data;
  const result: StudioQueryResult = {};

  for (const query of queries) {
    switch (query.type) {
      case "get_entity": {
        const entity = document.getEntity(query.entityId);
        if (entity) {
          result.entity = {
            id: entity.id,
            type: entity.type,
            position: entity.transform.position,
            bounds: entity.bounds,
          };
        }
        break;
      }

      case "list_entities": {
        const entities = document.getAllEntities();
        result.entities = [];
        for (const [id, entity] of entities) {
          if (entity.type === "group") continue;
          result.entities.push({
            id,
            type: entity.type,
            position: entity.transform.position,
            bounds: entity.bounds,
          });
        }
        break;
      }

      case "get_bounds": {
        const entities = document.getAllEntities();
        let minX = Infinity,
          minY = Infinity,
          minZ = Infinity;
        let maxX = -Infinity,
          maxY = -Infinity,
          maxZ = -Infinity;

        const targetIds = query.entityIds ?? [...entities.keys()];

        for (const id of targetIds) {
          const entity = entities.get(id);
          if (!entity?.bounds) continue;
          minX = Math.min(minX, entity.bounds.min[0]);
          minY = Math.min(minY, entity.bounds.min[1]);
          minZ = Math.min(minZ, entity.bounds.min[2]);
          maxX = Math.max(maxX, entity.bounds.max[0]);
          maxY = Math.max(maxY, entity.bounds.max[1]);
          maxZ = Math.max(maxZ, entity.bounds.max[2]);
        }

        if (minX !== Infinity) {
          result.bounds = {
            min: [minX, minY, minZ],
            max: [maxX, maxY, maxZ],
          };
        }
        break;
      }

      case "get_volume": {
        const entity = document.getEntity(query.entityId);
        if (entity) {
          // Prefer real volume from geometry evaluation over bounds estimate
          if (entity.volume !== undefined) {
            result.volume = entity.volume;
          } else if (entity.bounds) {
            const sizeX = entity.bounds.max[0] - entity.bounds.min[0];
            const sizeY = entity.bounds.max[1] - entity.bounds.min[1];
            const sizeZ = entity.bounds.max[2] - entity.bounds.min[2];
            result.volume = sizeX * sizeY * sizeZ;
          }
        }
        break;
      }

      case "get_surface_area": {
        const entity = document.getEntity(query.entityId);
        if (entity?.bounds) {
          const [w, h, d] = [
            entity.bounds.max[0] - entity.bounds.min[0],
            entity.bounds.max[1] - entity.bounds.min[1],
            entity.bounds.max[2] - entity.bounds.min[2],
          ];
          result.surfaceArea = 2 * (w * h + h * d + d * w);
        }
        break;
      }

      case "get_param": {
        const value = document.getParam(query.name);
        if (value !== undefined) {
          result.param = { name: query.name, value };
        }
        break;
      }

      case "list_params": {
        const params = document.getAllParams();
        result.params = [];
        for (const [name, value] of params) {
          result.params.push({ name, value });
        }
        break;
      }

      case "get_constraints": {
        const constraints = document.getConstraints(query.entityId);
        result.constraints = constraints.map((c) => ({
          parentId: c.parentId,
          constraint: { type: c.constraint.type },
        }));
        break;
      }
    }
  }

  return result;
}

interface StudioVerifyResult {
  passed: boolean;
  findings: Array<{
    check: string;
    entityId: string;
    severity: string;
    message: string;
    suggestedFix?: Command;
  }>;
  checksRun: string[];
}

async function handleStudioVerify(input: unknown): Promise<StudioVerifyResult> {
  const _parsed = StudioVerifyInput.safeParse(input);

  const config: CheckConfig = {};
  const namesCtx: NamesContext = { entityNames };
  const constraintCtx = {
    getConstraints: (entityId: string) => document.getConstraints(entityId),
  };

  const result = await verifyDocument(document, config, booleanContexts, namesCtx, constraintCtx);

  return {
    passed: result.passed,
    findings: result.findings,
    checksRun: result.checksRun,
  };
}

interface StudioExportResult {
  format: string;
  hash: string;
  byteLength: number;
  data?: string;
}

async function handleStudioExport(input: unknown): Promise<StudioExportResult> {
  const parsed = StudioExportInput.safeParse(input);

  // Evaluate pending geometry before exporting
  await document.evaluate();

  const options: GlbExportOptions = {};
  if (parsed.success) {
    options.normals = parsed.data.includeNormals;
    options.materials = parsed.data.includeMaterials;
    options.binary = parsed.data.binary ?? true;
  }

  const result = exportToGlb(document, options);

  return {
    format: result.format,
    hash: result.hash,
    byteLength: result.byteLength,
  };
}

interface StudioRenderInput {
  highlightIssues?: boolean;
  outputPath?: string;
}

interface StudioRenderResult {
  success: boolean;
  base64Png?: string;
  filePath?: string;
  sizeKb?: number;
  width?: number;
  height?: number;
  labels?: string[];
  error?: string;
}

async function handleStudioRender(input: unknown): Promise<StudioRenderResult> {
  const renderInput = input as StudioRenderInput;
  
  try {
    // Evaluate geometry to get real mesh data
    await document.evaluate();
    
    const entities = document.getAllEntities();
    const renderEntities: RenderEntity[] = [];
    
    // Collect all tool entity IDs from boolean operations - these are consumed by booleans
    // and should not be rendered (we render the result instead)
    const booleanToolIds = new Set<string>();
    const booleanTargetIds = new Set<string>();
    for (const ctx of booleanContexts) {
      for (const toolId of ctx.toolIds) {
        booleanToolIds.add(toolId);
      }
      // Also track targets that are consumed (not the same as the result)
      if (ctx.targetId !== ctx.resultId) {
        booleanTargetIds.add(ctx.targetId);
      }
    }
    
    for (const [id, entity] of entities) {
      // Skip boolean tool entities - they're consumed by the boolean operation
      if (booleanToolIds.has(id)) continue;
      // Skip intermediate boolean targets that aren't the final result
      if (booleanTargetIds.has(id)) continue;
      
      const renderEntity: RenderEntity = {
        id,
        name: entityNames.get(id),
        type: entity.type as "box" | "sphere" | "cylinder" | "group",
      };
      
      // Include real mesh data for accurate rendering
      if (entity.meshData) {
        renderEntity.meshData = {
          vertices: Array.from(entity.meshData.vertices),
          indices: Array.from(entity.meshData.indices),
          normals: entity.meshData.normals ? Array.from(entity.meshData.normals) : undefined,
        };
      }
      
      // Also include bounds as fallback
      if (entity.bounds) {
        renderEntity.bounds = {
          min: [entity.bounds.min[0], entity.bounds.min[1], entity.bounds.min[2]],
          max: [entity.bounds.max[0], entity.bounds.max[1], entity.bounds.max[2]],
        };
      }
      
      // Skip entities with neither mesh data nor bounds
      if (!renderEntity.meshData && !renderEntity.bounds) continue;
      
      renderEntities.push(renderEntity);
    }
    
    let issueEntityIds: string[] = [];
    const issueSeverities = new Map<string, "error" | "warning" | "info">();
    
    if (renderInput.highlightIssues) {
      const config: CheckConfig = {};
      const namesCtx: NamesContext = { entityNames };
      const verifyResult = await verifyDocument(document, config, booleanContexts, namesCtx);
      
      // Only highlight warning and error findings, not info
      for (const finding of verifyResult.findings) {
        if (finding.severity === "warning" || finding.severity === "error") {
          issueEntityIds.push(finding.entityId);
          issueSeverities.set(finding.entityId, finding.severity);
        }
      }
    }
    
    const result = await renderContactSheet({
      entities: renderEntities,
      highlightIssues: renderInput.highlightIssues,
      issueEntityIds,
      issueSeverities,
      outputPath: renderInput.outputPath,
    });
    
    // Collect rendered labels from entities with names
    const labels = renderEntities
      .filter(e => e.name)
      .map(e => e.name!);
    
    return {
      success: true,
      base64Png: result.base64Png,
      filePath: result.filePath,
      sizeKb: result.sizeKb,
      width: result.width,
      height: result.height,
      labels,
    };
  } catch (err) {
    return {
      success: false,
      error: String(err),
    };
  }
}

// =============================================================================
// MCP Server
// =============================================================================

/** Create and configure the MCP server */
export function createServer(): Server {
  const server = new Server(
    {
      name: "plinth",
      version: "0.0.1",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    let result: unknown;

    switch (name) {
      case "studio_run":
        result = handleStudioRun(args);
        break;
      case "studio_query":
        result = await handleStudioQuery(args);
        break;
      case "studio_verify":
        result = await handleStudioVerify(args);
        break;
      case "studio_render": {
        const renderResult = await handleStudioRender(args);
        if (renderResult.success && renderResult.base64Png) {
          return {
            content: [
              {
                type: "image" as const,
                data: renderResult.base64Png,
                mimeType: "image/png",
              },
              {
                type: "text" as const,
                text: JSON.stringify({
                  success: true,
                  filePath: renderResult.filePath,
                  sizeKb: renderResult.sizeKb,
                  width: renderResult.width,
                  height: renderResult.height,
                  labels: renderResult.labels,
                }, null, 2),
              },
            ],
          };
        }
        result = renderResult;
        break;
      }
      case "studio_export":
        result = await handleStudioExport(args);
        break;
      case "studio_reset":
        resetState();
        result = { success: true, message: "Document reset to empty state" };
        break;
      default:
        return {
          content: [
            {
              type: "text" as const,
              text: `Unknown tool: ${name}`,
            },
          ],
          isError: true,
        };
    }

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  });

  return server;
}

/** Reset server state (for testing) */
export function resetState(): void {
  document = new Document();
  entityNames.clear();
  booleanContexts.length = 0;
}

/** Get current document (for testing) */
export function getDocument(): Document {
  return document;
}

/** Run the MCP server on stdio */
export async function runServer(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// Export types
export type { Tool, CallToolResult };
