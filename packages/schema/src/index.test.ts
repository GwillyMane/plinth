import { describe, it, expect } from "vitest";
import {
  EntityId,
  Vec3,
  Quaternion,
  BoundingBox,
  Material,
  canonicalJson,
  newEntityId,
  newCommandId,
  Command,
  CommandType,
  CreateBoxCommand,
  CreateSphereCommand,
  CreateCylinderCommand,
  CreateConeCommand,
  CreateTorusCommand,
  TranslateCommand,
  RotateCommand,
  ScaleCommand,
  BooleanUnionCommand,
  BooleanSubtractCommand,
  BooleanIntersectCommand,
  DeleteCommand,
  CloneCommand,
  GroupCommand,
  UngroupCommand,
  ExtrudeCommand,
  RevolveCommand,
  FilletCommand,
  ChamferCommand,
  SetMaterialCommand,
  CheckpointCommand,
  Query,
  VerifyCheck,
  RenderOptions,
  ExportOptions,
  StudioRunInput,
  StudioRunOutput,
  getJsonSchemas,
  IDENTITY_QUATERNION,
  ORIGIN,
  UNIT_SCALE,
} from "./index.js";

describe("@plinth/schema", () => {
  describe("Base Types", () => {
    it("validates EntityId as UUID", () => {
      const validId = "550e8400-e29b-41d4-a716-446655440000";
      expect(EntityId.safeParse(validId).success).toBe(true);
      expect(EntityId.safeParse("not-a-uuid").success).toBe(false);
      expect(EntityId.safeParse("").success).toBe(false);
    });

    it("validates Vec3 as 3-tuple of numbers", () => {
      expect(Vec3.safeParse([1, 2, 3]).success).toBe(true);
      expect(Vec3.safeParse([0.001, -0.5, 100.0]).success).toBe(true);
      expect(Vec3.safeParse([1, 2]).success).toBe(false);
      expect(Vec3.safeParse([1, 2, "3"]).success).toBe(false);
      expect(Vec3.safeParse([1, 2, 3, 4]).success).toBe(false);
    });

    it("validates Quaternion as 4-tuple of numbers", () => {
      expect(Quaternion.safeParse([0, 0, 0, 1]).success).toBe(true);
      expect(Quaternion.safeParse([0.5, 0.5, 0.5, 0.5]).success).toBe(true);
      expect(Quaternion.safeParse([0, 0, 1]).success).toBe(false);
    });

    it("validates BoundingBox", () => {
      const bbox = { min: [0, 0, 0], max: [1, 1, 1] };
      expect(BoundingBox.safeParse(bbox).success).toBe(true);
      expect(BoundingBox.safeParse({ min: [0, 0, 0] }).success).toBe(false);
    });

    it("validates Material", () => {
      expect(Material.safeParse({}).success).toBe(true);
      expect(Material.safeParse({ color: [1, 0, 0, 1] }).success).toBe(true);
      expect(Material.safeParse({ metallic: 0.5, roughness: 0.5 }).success).toBe(true);
      expect(Material.safeParse({ metallic: 1.5 }).success).toBe(false);
    });
  });

  describe("Command Schemas", () => {
    const baseCommand = {
      id: "550e8400-e29b-41d4-a716-446655440000",
      seq: 0,
      ts: Date.now(),
      source: "agent" as const,
    };

    it("validates all 21 command types", () => {
      const commandTypes = CommandType.options;
      expect(commandTypes).toHaveLength(21);
    });

    it("validates CreateBoxCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "create_box" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        size: [1, 2, 3] as [number, number, number],
      };
      expect(CreateBoxCommand.safeParse(cmd).success).toBe(true);
      expect(Command.safeParse(cmd).success).toBe(true);
    });

    it("validates CreateSphereCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "create_sphere" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        radius: 0.5,
        segments: 32,
      };
      expect(CreateSphereCommand.safeParse(cmd).success).toBe(true);
      expect(Command.safeParse(cmd).success).toBe(true);
    });

    it("validates CreateCylinderCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "create_cylinder" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        radius: 0.5,
        height: 2,
        segments: 32,
      };
      expect(CreateCylinderCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates CreateConeCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "create_cone" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        radiusBottom: 0.5,
        radiusTop: 0,
        height: 1,
      };
      expect(CreateConeCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates CreateTorusCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "create_torus" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        majorRadius: 1,
        minorRadius: 0.3,
      };
      expect(CreateTorusCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates TranslateCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "translate" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        delta: [1, 0, 0] as [number, number, number],
      };
      expect(TranslateCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates RotateCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "rotate" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        rotation: [0, 0, 0.707, 0.707] as [number, number, number, number],
      };
      expect(RotateCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates ScaleCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "scale" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        factor: [2, 2, 2] as [number, number, number],
      };
      expect(ScaleCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates BooleanUnionCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "boolean_union" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        operands: [
          "770e8400-e29b-41d4-a716-446655440002",
          "880e8400-e29b-41d4-a716-446655440003",
        ],
      };
      expect(BooleanUnionCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates BooleanSubtractCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "boolean_subtract" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        target: "770e8400-e29b-41d4-a716-446655440002",
        tools: ["880e8400-e29b-41d4-a716-446655440003"],
      };
      expect(BooleanSubtractCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates BooleanIntersectCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "boolean_intersect" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        operands: [
          "770e8400-e29b-41d4-a716-446655440002",
          "880e8400-e29b-41d4-a716-446655440003",
        ],
      };
      expect(BooleanIntersectCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates DeleteCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "delete" as const,
        entityIds: ["660e8400-e29b-41d4-a716-446655440001"],
      };
      expect(DeleteCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates CloneCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "clone" as const,
        sourceId: "660e8400-e29b-41d4-a716-446655440001",
        entityId: "770e8400-e29b-41d4-a716-446655440002",
        offset: [1, 0, 0] as [number, number, number],
      };
      expect(CloneCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates GroupCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "group" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        children: [
          "770e8400-e29b-41d4-a716-446655440002",
          "880e8400-e29b-41d4-a716-446655440003",
        ],
        name: "My Group",
      };
      expect(GroupCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates UngroupCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "ungroup" as const,
        groupId: "660e8400-e29b-41d4-a716-446655440001",
      };
      expect(UngroupCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates ExtrudeCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "extrude" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        sourceId: "770e8400-e29b-41d4-a716-446655440002",
        direction: [0, 1, 0] as [number, number, number],
        cap: true,
      };
      expect(ExtrudeCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates RevolveCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "revolve" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        sourceId: "770e8400-e29b-41d4-a716-446655440002",
        axis: [0, 1, 0] as [number, number, number],
        axisOrigin: [0, 0, 0] as [number, number, number],
        angle: Math.PI * 2,
      };
      expect(RevolveCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates FilletCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "fillet" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        radius: 0.1,
      };
      expect(FilletCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates ChamferCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "chamfer" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        distance: 0.05,
      };
      expect(ChamferCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates SetMaterialCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "set_material" as const,
        entityId: "660e8400-e29b-41d4-a716-446655440001",
        material: { color: [1, 0, 0, 1] as [number, number, number, number] },
      };
      expect(SetMaterialCommand.safeParse(cmd).success).toBe(true);
    });

    it("validates CheckpointCommand", () => {
      const cmd = {
        ...baseCommand,
        type: "checkpoint" as const,
        name: "Before Boolean",
        description: "Save point before complex operation",
      };
      expect(CheckpointCommand.safeParse(cmd).success).toBe(true);
    });

    it("rejects invalid command types", () => {
      const cmd = {
        ...baseCommand,
        type: "invalid_command",
      };
      expect(Command.safeParse(cmd).success).toBe(false);
    });

    it("rejects commands with missing required fields", () => {
      const cmd = {
        ...baseCommand,
        type: "create_box" as const,
        // missing entityId and size
      };
      expect(CreateBoxCommand.safeParse(cmd).success).toBe(false);
    });
  });

  describe("Query Schemas", () => {
    it("validates GetEntityQuery", () => {
      const query = {
        type: "get_entity" as const,
        entityId: "550e8400-e29b-41d4-a716-446655440000",
      };
      expect(Query.safeParse(query).success).toBe(true);
    });

    it("validates ListEntitiesQuery", () => {
      const query = {
        type: "list_entities" as const,
        filter: { types: ["box", "sphere"] },
      };
      expect(Query.safeParse(query).success).toBe(true);
    });

    it("validates GetBoundsQuery", () => {
      const query = {
        type: "get_bounds" as const,
      };
      expect(Query.safeParse(query).success).toBe(true);
    });

    it("validates GetVolumeQuery", () => {
      const query = {
        type: "get_volume" as const,
        entityId: "550e8400-e29b-41d4-a716-446655440000",
      };
      expect(Query.safeParse(query).success).toBe(true);
    });

    it("validates GetSurfaceAreaQuery", () => {
      const query = {
        type: "get_surface_area" as const,
        entityId: "550e8400-e29b-41d4-a716-446655440000",
      };
      expect(Query.safeParse(query).success).toBe(true);
    });
  });

  describe("Verify Schemas", () => {
    it("validates IsManifoldCheck", () => {
      const check = {
        type: "is_manifold" as const,
        entityId: "550e8400-e29b-41d4-a716-446655440000",
      };
      expect(VerifyCheck.safeParse(check).success).toBe(true);
    });

    it("validates IsWatertightCheck", () => {
      const check = {
        type: "is_watertight" as const,
        entityId: "550e8400-e29b-41d4-a716-446655440000",
      };
      expect(VerifyCheck.safeParse(check).success).toBe(true);
    });

    it("validates CheckSelfIntersectionsCheck", () => {
      const check = {
        type: "check_self_intersections" as const,
        entityId: "550e8400-e29b-41d4-a716-446655440000",
      };
      expect(VerifyCheck.safeParse(check).success).toBe(true);
    });
  });

  describe("Render Schemas", () => {
    it("validates RenderOptions", () => {
      const opts = {
        width: 1920,
        height: 1080,
        camera: {
          position: [5, 5, 5] as [number, number, number],
          target: [0, 0, 0] as [number, number, number],
          fov: 45,
        },
        background: [0.1, 0.1, 0.1, 1] as [number, number, number, number],
      };
      expect(RenderOptions.safeParse(opts).success).toBe(true);
    });

    it("rejects invalid dimensions", () => {
      const opts = {
        width: 0,
        height: 1080,
      };
      expect(RenderOptions.safeParse(opts).success).toBe(false);
    });
  });

  describe("Export Schemas", () => {
    it("validates ExportOptions", () => {
      const opts = {
        format: "gltf" as const,
        binary: false,
        includeNormals: true,
      };
      expect(ExportOptions.safeParse(opts).success).toBe(true);
    });

    it("validates all export formats", () => {
      const formats = ["gltf", "glb", "stl", "obj", "ply", "step"];
      for (const format of formats) {
        expect(ExportOptions.safeParse({ format }).success).toBe(true);
      }
    });
  });

  describe("MCP Tool Schemas", () => {
    it("validates StudioRunInput", () => {
      const input = {
        commands: [
          {
            id: "550e8400-e29b-41d4-a716-446655440000",
            seq: 0,
            ts: Date.now(),
            source: "agent" as const,
            type: "create_box" as const,
            entityId: "660e8400-e29b-41d4-a716-446655440001",
            size: [1, 1, 1] as [number, number, number],
          },
        ],
      };
      expect(StudioRunInput.safeParse(input).success).toBe(true);
    });

    it("validates StudioRunOutput", () => {
      const output = {
        success: true,
        executed: 1,
        logHash: "abc123",
        geoHash: "def456",
      };
      expect(StudioRunOutput.safeParse(output).success).toBe(true);
    });

    it("validates StudioRunOutput with errors", () => {
      const output = {
        success: false,
        executed: 0,
        logHash: "abc123",
        geoHash: "def456",
        errors: [
          {
            commandId: "550e8400-e29b-41d4-a716-446655440000",
            message: "Entity not found",
          },
        ],
      };
      expect(StudioRunOutput.safeParse(output).success).toBe(true);
    });
  });

  describe("Canonical JSON", () => {
    it("produces sorted keys at top level", () => {
      const obj = { z: 1, a: 2, m: 3 };
      expect(canonicalJson(obj)).toBe('{"a":2,"m":3,"z":1}');
    });

    it("produces sorted keys in nested objects", () => {
      const obj = { b: { z: 1, a: 2 }, a: 1 };
      expect(canonicalJson(obj)).toBe('{"a":1,"b":{"a":2,"z":1}}');
    });

    it("preserves array order", () => {
      const obj = { arr: [3, 1, 2] };
      expect(canonicalJson(obj)).toBe('{"arr":[3,1,2]}');
    });

    it("produces consistent output for same data", () => {
      const obj1 = { b: 2, a: 1 };
      const obj2 = { a: 1, b: 2 };
      expect(canonicalJson(obj1)).toBe(canonicalJson(obj2));
    });

    it("handles complex command objects", () => {
      const cmd = {
        type: "create_box",
        size: [1, 2, 3],
        entityId: "abc",
        id: "def",
        seq: 0,
        ts: 1000,
        source: "agent",
      };
      const json = canonicalJson(cmd);
      expect(json).toBe(
        '{"entityId":"abc","id":"def","seq":0,"size":[1,2,3],"source":"agent","ts":1000,"type":"create_box"}'
      );
    });
  });

  describe("ID Generators", () => {
    it("generates valid entity IDs", () => {
      const id = newEntityId();
      expect(EntityId.safeParse(id).success).toBe(true);
    });

    it("generates unique entity IDs", () => {
      const ids = new Set<string>();
      for (let i = 0; i < 100; i++) {
        ids.add(newEntityId());
      }
      expect(ids.size).toBe(100);
    });

    it("generates valid command IDs", () => {
      const id = newCommandId();
      expect(EntityId.safeParse(id).success).toBe(true);
    });
  });

  describe("Constants", () => {
    it("exports correct identity quaternion", () => {
      expect(IDENTITY_QUATERNION).toEqual([0, 0, 0, 1]);
    });

    it("exports correct origin", () => {
      expect(ORIGIN).toEqual([0, 0, 0]);
    });

    it("exports correct unit scale", () => {
      expect(UNIT_SCALE).toEqual([1, 1, 1]);
    });
  });

  describe("JSON Schema Export", () => {
    it("generates JSON schemas for MCP tools", () => {
      const schemas = getJsonSchemas();
      
      expect(schemas.studio_run.input).toBeDefined();
      expect(schemas.studio_run.output).toBeDefined();
      expect(schemas.studio_query.input).toBeDefined();
      expect(schemas.studio_verify.input).toBeDefined();
      expect(schemas.studio_render.input).toBeDefined();
      expect(schemas.studio_export.input).toBeDefined();
      expect(schemas.command).toBeDefined();
      expect(schemas.query).toBeDefined();
      expect(schemas.verifyCheck).toBeDefined();
    });

    it("generates valid JSON schema structure", () => {
      const schemas = getJsonSchemas();
      
      expect(schemas.command).toHaveProperty("$schema");
      expect(schemas.command).toHaveProperty("definitions");
    });
  });
});
