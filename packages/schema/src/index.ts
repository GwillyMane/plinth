/**
 * @plinth/schema - Zod command/result schemas, ids, canonical JSON
 *
 * Units: meters, Y-up, right-handed coordinate system
 * Browser/worker compatible (no Node-only APIs)
 *
 * MCP Tools:
 * - studio_run: Execute commands that modify the document
 * - studio_query: Query document state
 * - studio_verify: Run verification checks
 * - studio_render: Render views
 * - studio_export: Export to file formats
 */

import { z } from "zod";

// =============================================================================
// Base Types
// =============================================================================

/** Unique identifier for entities in the document (UUID v4) */
export const EntityId = z.string().uuid();
export type EntityId = z.infer<typeof EntityId>;

/** Command sequence number for ordering */
export const SequenceNumber = z.number().int().nonnegative();
export type SequenceNumber = z.infer<typeof SequenceNumber>;

/** Timestamp in milliseconds since epoch */
export const Timestamp = z.number().int().nonnegative();
export type Timestamp = z.infer<typeof Timestamp>;

/** 3D vector in meters, Y-up right-handed */
export const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
export type Vec3 = z.infer<typeof Vec3>;

/** Quaternion for rotation [x, y, z, w] */
export const Quaternion = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export type Quaternion = z.infer<typeof Quaternion>;

/** Euler angles in radians [x, y, z] */
export const EulerAngles = z.tuple([z.number(), z.number(), z.number()]);
export type EulerAngles = z.infer<typeof EulerAngles>;

/** Bounding box in meters */
export const BoundingBox = z.object({
  min: Vec3,
  max: Vec3,
});
export type BoundingBox = z.infer<typeof BoundingBox>;

/** RGBA color [0-1] */
export const Color = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export type Color = z.infer<typeof Color>;

/** Material definition */
export const Material = z.object({
  color: Color.optional(),
  metallic: z.number().min(0).max(1).optional(),
  roughness: z.number().min(0).max(1).optional(),
  emissive: Color.optional(),
});
export type Material = z.infer<typeof Material>;

// =============================================================================
// Primitive Types
// =============================================================================

export const PrimitiveType = z.enum([
  "box",
  "sphere",
  "cylinder",
  "cone",
  "torus",
]);
export type PrimitiveType = z.infer<typeof PrimitiveType>;

// =============================================================================
// Parameter and Expression Types
// =============================================================================

/** Parameter name (alphanumeric + underscore, starts with letter) */
export const ParamName = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/);
export type ParamName = z.infer<typeof ParamName>;

/** Parameter value (numbers only for now) */
export const ParamValue = z.number();
export type ParamValue = z.infer<typeof ParamValue>;

/** Expression referencing params (e.g. "wall_height + 0.5") */
export const Expression = z.string();
export type Expression = z.infer<typeof Expression>;

// =============================================================================
// Constraint Types
// =============================================================================

/** Box face names for attachment */
export const BoxFace = z.enum(["top", "bottom", "pos_x", "neg_x", "pos_z", "neg_z"]);
export type BoxFace = z.infer<typeof BoxFace>;

/** Axis for alignment */
export const Axis = z.enum(["x", "y", "z"]);
export type Axis = z.infer<typeof Axis>;

/** Constraint definition for attach (face-to-face with offset) */
export const AttachConstraint = z.object({
  type: z.literal("attach"),
  childFace: BoxFace.describe("Face of the child entity to attach"),
  parentFace: BoxFace.describe("Face of the parent entity to attach to"),
  offset: z.number().optional().describe("Offset along face normal in meters"),
});
export type AttachConstraint = z.infer<typeof AttachConstraint>;

/** Constraint definition for align (align centers on axis) */
export const AlignConstraint = z.object({
  type: z.literal("align"),
  axis: Axis.describe("Axis to align on"),
  offset: z.number().optional().describe("Offset from parent center on axis"),
});
export type AlignConstraint = z.infer<typeof AlignConstraint>;

/** Constraint definition for center_on (center on parent in XZ plane) */
export const CenterOnConstraint = z.object({
  type: z.literal("center_on"),
  axes: z.array(Axis).optional().describe("Axes to center on, defaults to [x, z]"),
});
export type CenterOnConstraint = z.infer<typeof CenterOnConstraint>;

/** Constraint definition for distance (maintain distance from parent) */
export const DistanceConstraint = z.object({
  type: z.literal("distance"),
  axis: Axis.describe("Axis to maintain distance on"),
  value: z.union([z.number(), Expression]).describe("Distance value or expression"),
});
export type DistanceConstraint = z.infer<typeof DistanceConstraint>;

/** Union of all constraint types */
export const Constraint = z.discriminatedUnion("type", [
  AttachConstraint,
  AlignConstraint,
  CenterOnConstraint,
  DistanceConstraint,
]);
export type Constraint = z.infer<typeof Constraint>;

// =============================================================================
// Profile Types (2D shapes for extrude/revolve)
// =============================================================================

/** 2D point in meters */
export const Vec2 = z.tuple([z.number(), z.number()]);
export type Vec2 = z.infer<typeof Vec2>;

/** Line segment in a profile */
export const ProfileLineTo = z.object({
  type: z.literal("line"),
  to: Vec2.describe("End point of line segment"),
});
export type ProfileLineTo = z.infer<typeof ProfileLineTo>;

/** Arc segment in a profile */
export const ProfileArcTo = z.object({
  type: z.literal("arc"),
  to: Vec2.describe("End point of arc"),
  center: Vec2.describe("Center of arc circle"),
  clockwise: z.boolean().optional().describe("Arc direction, default counter-clockwise"),
});
export type ProfileArcTo = z.infer<typeof ProfileArcTo>;

/** Profile segment union */
export const ProfileSegment = z.discriminatedUnion("type", [
  ProfileLineTo,
  ProfileArcTo,
]);
export type ProfileSegment = z.infer<typeof ProfileSegment>;

/** Complete 2D profile definition */
export const ProfileDef = z.object({
  start: Vec2.describe("Starting point of the profile"),
  segments: z.array(ProfileSegment).min(1).describe("Segments making up the profile"),
  closed: z.boolean().optional().describe("Whether profile is closed, default true"),
});
export type ProfileDef = z.infer<typeof ProfileDef>;

// =============================================================================
// Modifier Types (array, mirror, bevel)
// =============================================================================

/** Mirror plane */
export const MirrorPlane = z.enum(["xy", "xz", "yz"]);
export type MirrorPlane = z.infer<typeof MirrorPlane>;

/** Array modifier */
export const ArrayModifier = z.object({
  type: z.literal("array"),
  count: z.number().int().min(1).describe("Number of copies (including original)"),
  offset: Vec3.describe("Offset between copies"),
  relative: z.boolean().optional().describe("Offset relative to object size, default false"),
});
export type ArrayModifier = z.infer<typeof ArrayModifier>;

/** Mirror modifier */
export const MirrorModifier = z.object({
  type: z.literal("mirror"),
  plane: MirrorPlane.describe("Mirror plane"),
  merge: z.boolean().optional().describe("Merge mirrored geometry, default true"),
  offset: z.number().optional().describe("Offset from plane in meters"),
});
export type MirrorModifier = z.infer<typeof MirrorModifier>;

/** Bevel modifier (chamfer-style via Minkowski/inset for manifold output) */
export const BevelModifier = z.object({
  type: z.literal("bevel"),
  width: z.number().positive().describe("Bevel width in meters"),
  segments: z.number().int().min(1).max(32).optional().describe("Number of segments, default 1"),
});
export type BevelModifier = z.infer<typeof BevelModifier>;

/** Modifier union */
export const Modifier = z.discriminatedUnion("type", [
  ArrayModifier,
  MirrorModifier,
  BevelModifier,
]);
export type Modifier = z.infer<typeof Modifier>;

// =============================================================================
// Command Schemas (35 commands)
// =============================================================================

/** Base command header */
const CommandHeader = z.object({
  id: EntityId.describe("Unique command ID"),
  seq: SequenceNumber.describe("Sequence number for ordering"),
  ts: Timestamp.describe("Command timestamp"),
  source: z.enum(["agent", "human"]).describe("Command source"),
});

// --- Primitive Creation Commands (5) ---

export const CreateBoxCommand = CommandHeader.extend({
  type: z.literal("create_box"),
  entityId: EntityId.describe("ID for the new entity"),
  size: Vec3.describe("Box dimensions [width, height, depth] in meters"),
  center: Vec3.optional().describe("Center position, defaults to origin"),
});
export type CreateBoxCommand = z.infer<typeof CreateBoxCommand>;

export const CreateSphereCommand = CommandHeader.extend({
  type: z.literal("create_sphere"),
  entityId: EntityId.describe("ID for the new entity"),
  radius: z.number().positive().describe("Sphere radius in meters"),
  segments: z.number().int().min(4).max(128).optional().describe("Number of segments"),
  center: Vec3.optional().describe("Center position, defaults to origin"),
});
export type CreateSphereCommand = z.infer<typeof CreateSphereCommand>;

export const CreateCylinderCommand = CommandHeader.extend({
  type: z.literal("create_cylinder"),
  entityId: EntityId.describe("ID for the new entity"),
  radius: z.number().positive().describe("Cylinder radius in meters"),
  height: z.number().positive().describe("Cylinder height in meters"),
  segments: z.number().int().min(3).max(128).optional().describe("Number of segments"),
  center: Vec3.optional().describe("Center position, defaults to origin"),
});
export type CreateCylinderCommand = z.infer<typeof CreateCylinderCommand>;

export const CreateConeCommand = CommandHeader.extend({
  type: z.literal("create_cone"),
  entityId: EntityId.describe("ID for the new entity"),
  radiusBottom: z.number().nonnegative().describe("Bottom radius in meters"),
  radiusTop: z.number().nonnegative().describe("Top radius in meters"),
  height: z.number().positive().describe("Cone height in meters"),
  segments: z.number().int().min(3).max(128).optional().describe("Number of segments"),
  center: Vec3.optional().describe("Center position, defaults to origin"),
});
export type CreateConeCommand = z.infer<typeof CreateConeCommand>;

export const CreateTorusCommand = CommandHeader.extend({
  type: z.literal("create_torus"),
  entityId: EntityId.describe("ID for the new entity"),
  majorRadius: z.number().positive().describe("Major radius (tube center) in meters"),
  minorRadius: z.number().positive().describe("Minor radius (tube radius) in meters"),
  majorSegments: z.number().int().min(3).max(128).optional(),
  minorSegments: z.number().int().min(3).max(128).optional(),
  center: Vec3.optional().describe("Center position, defaults to origin"),
});
export type CreateTorusCommand = z.infer<typeof CreateTorusCommand>;

// --- Transform Commands (3) ---

export const TranslateCommand = CommandHeader.extend({
  type: z.literal("translate"),
  entityId: EntityId.describe("Entity to transform"),
  delta: Vec3.describe("Translation vector in meters"),
});
export type TranslateCommand = z.infer<typeof TranslateCommand>;

export const RotateCommand = CommandHeader.extend({
  type: z.literal("rotate"),
  entityId: EntityId.describe("Entity to transform"),
  rotation: Quaternion.describe("Rotation quaternion [x, y, z, w]"),
  pivot: Vec3.optional().describe("Pivot point, defaults to entity center"),
});
export type RotateCommand = z.infer<typeof RotateCommand>;

export const ScaleCommand = CommandHeader.extend({
  type: z.literal("scale"),
  entityId: EntityId.describe("Entity to transform"),
  factor: Vec3.describe("Scale factors [x, y, z]"),
  pivot: Vec3.optional().describe("Pivot point, defaults to entity center"),
});
export type ScaleCommand = z.infer<typeof ScaleCommand>;

// --- Boolean/CSG Commands (3) ---

export const BooleanUnionCommand = CommandHeader.extend({
  type: z.literal("boolean_union"),
  entityId: EntityId.describe("ID for the result entity"),
  operands: z.array(EntityId).min(2).describe("Entity IDs to union"),
  deleteOperands: z.boolean().optional().describe("Delete operand entities after operation"),
});
export type BooleanUnionCommand = z.infer<typeof BooleanUnionCommand>;

export const BooleanSubtractCommand = CommandHeader.extend({
  type: z.literal("boolean_subtract"),
  entityId: EntityId.describe("ID for the result entity"),
  target: EntityId.describe("Entity to subtract from"),
  tools: z.array(EntityId).min(1).describe("Entities to subtract"),
  deleteOperands: z.boolean().optional().describe("Delete operand entities after operation"),
});
export type BooleanSubtractCommand = z.infer<typeof BooleanSubtractCommand>;

export const BooleanIntersectCommand = CommandHeader.extend({
  type: z.literal("boolean_intersect"),
  entityId: EntityId.describe("ID for the result entity"),
  operands: z.array(EntityId).min(2).describe("Entity IDs to intersect"),
  deleteOperands: z.boolean().optional().describe("Delete operand entities after operation"),
});
export type BooleanIntersectCommand = z.infer<typeof BooleanIntersectCommand>;

// --- Organization Commands (4) ---

export const DeleteCommand = CommandHeader.extend({
  type: z.literal("delete"),
  entityIds: z.array(EntityId).min(1).describe("Entities to delete"),
});
export type DeleteCommand = z.infer<typeof DeleteCommand>;

export const CloneCommand = CommandHeader.extend({
  type: z.literal("clone"),
  sourceId: EntityId.describe("Entity to clone"),
  entityId: EntityId.describe("ID for the cloned entity"),
  offset: Vec3.optional().describe("Offset for the clone"),
});
export type CloneCommand = z.infer<typeof CloneCommand>;

export const GroupCommand = CommandHeader.extend({
  type: z.literal("group"),
  entityId: EntityId.describe("ID for the new group"),
  children: z.array(EntityId).min(1).describe("Entities to group"),
  name: z.string().optional().describe("Group name"),
});
export type GroupCommand = z.infer<typeof GroupCommand>;

export const UngroupCommand = CommandHeader.extend({
  type: z.literal("ungroup"),
  groupId: EntityId.describe("Group to ungroup"),
});
export type UngroupCommand = z.infer<typeof UngroupCommand>;

// --- Modeling Commands (4) ---

export const ExtrudeCommand = CommandHeader.extend({
  type: z.literal("extrude"),
  entityId: EntityId.describe("ID for the result entity"),
  sourceId: EntityId.describe("Source face or profile entity"),
  direction: Vec3.describe("Extrusion direction and distance in meters"),
  cap: z.boolean().optional().describe("Cap the ends"),
});
export type ExtrudeCommand = z.infer<typeof ExtrudeCommand>;

export const RevolveCommand = CommandHeader.extend({
  type: z.literal("revolve"),
  entityId: EntityId.describe("ID for the result entity"),
  sourceId: EntityId.describe("Source profile entity"),
  axis: Vec3.describe("Revolution axis"),
  axisOrigin: Vec3.describe("Point on the axis"),
  angle: z.number().describe("Revolution angle in radians"),
  segments: z.number().int().min(3).max(360).optional(),
});
export type RevolveCommand = z.infer<typeof RevolveCommand>;

export const FilletCommand = CommandHeader.extend({
  type: z.literal("fillet"),
  entityId: EntityId.describe("Entity to fillet"),
  edgeIndices: z.array(z.number().int().nonnegative()).optional().describe("Edge indices, all if omitted"),
  radius: z.number().positive().describe("Fillet radius in meters"),
});
export type FilletCommand = z.infer<typeof FilletCommand>;

export const ChamferCommand = CommandHeader.extend({
  type: z.literal("chamfer"),
  entityId: EntityId.describe("Entity to chamfer"),
  edgeIndices: z.array(z.number().int().nonnegative()).optional().describe("Edge indices, all if omitted"),
  distance: z.number().positive().describe("Chamfer distance in meters"),
});
export type ChamferCommand = z.infer<typeof ChamferCommand>;

// --- Material Command (1) ---

export const SetMaterialCommand = CommandHeader.extend({
  type: z.literal("set_material"),
  entityId: EntityId.describe("Entity to apply material to"),
  material: Material.describe("Material properties"),
});
export type SetMaterialCommand = z.infer<typeof SetMaterialCommand>;

// --- Document Command (1) ---

export const CheckpointCommand = CommandHeader.extend({
  type: z.literal("checkpoint"),
  name: z.string().describe("Checkpoint name"),
  description: z.string().optional().describe("Optional description"),
});
export type CheckpointCommand = z.infer<typeof CheckpointCommand>;

// --- Parameter Commands (2) ---

export const SetParamCommand = CommandHeader.extend({
  type: z.literal("set_param"),
  name: ParamName.describe("Parameter name"),
  value: ParamValue.describe("Parameter value"),
});
export type SetParamCommand = z.infer<typeof SetParamCommand>;

export const DeleteParamCommand = CommandHeader.extend({
  type: z.literal("delete_param"),
  name: ParamName.describe("Parameter name to delete"),
});
export type DeleteParamCommand = z.infer<typeof DeleteParamCommand>;

// --- Constraint Commands (4) ---

export const SetConstraintCommand = CommandHeader.extend({
  type: z.literal("set_constraint"),
  entityId: EntityId.describe("Entity to constrain"),
  parentId: EntityId.describe("Parent entity to constrain to"),
  constraint: Constraint.describe("Constraint definition"),
});
export type SetConstraintCommand = z.infer<typeof SetConstraintCommand>;

export const RemoveConstraintCommand = CommandHeader.extend({
  type: z.literal("remove_constraint"),
  entityId: EntityId.describe("Entity to remove constraint from"),
  constraintType: z.enum(["attach", "align", "center_on", "distance"]).optional()
    .describe("Specific constraint type to remove, or all if omitted"),
});
export type RemoveConstraintCommand = z.infer<typeof RemoveConstraintCommand>;

export const SetParentCommand = CommandHeader.extend({
  type: z.literal("set_parent"),
  entityId: EntityId.describe("Entity to parent"),
  parentId: EntityId.describe("New parent entity"),
});
export type SetParentCommand = z.infer<typeof SetParentCommand>;

export const ClearParentCommand = CommandHeader.extend({
  type: z.literal("clear_parent"),
  entityId: EntityId.describe("Entity to unparent"),
});
export type ClearParentCommand = z.infer<typeof ClearParentCommand>;

// --- Name Command (1) ---

export const SetNameCommand = CommandHeader.extend({
  type: z.literal("set_name"),
  entityId: EntityId.describe("Entity to name"),
  name: z.string().describe("Name for the entity"),
});
export type SetNameCommand = z.infer<typeof SetNameCommand>;

// --- Profile Commands (2) ---

export const CreateProfileCommand = CommandHeader.extend({
  type: z.literal("create_profile"),
  entityId: EntityId.describe("ID for the new profile entity"),
  profile: ProfileDef.describe("Profile definition"),
  plane: z.enum(["xy", "xz", "yz"]).optional().describe("Profile plane, default xy"),
});
export type CreateProfileCommand = z.infer<typeof CreateProfileCommand>;

export const EditProfileCommand = CommandHeader.extend({
  type: z.literal("edit_profile"),
  entityId: EntityId.describe("Profile entity to edit"),
  profile: ProfileDef.describe("New profile definition"),
});
export type EditProfileCommand = z.infer<typeof EditProfileCommand>;

// --- Profile Operations (2) ---

export const ExtrudeProfileCommand = CommandHeader.extend({
  type: z.literal("extrude_profile"),
  entityId: EntityId.describe("ID for the resulting mesh"),
  profileId: EntityId.describe("Source profile entity"),
  height: z.number().positive().describe("Extrusion height in meters"),
  taper: z.number().optional().describe("Scale at top relative to base, default 1.0"),
  twist: z.number().optional().describe("Twist angle in radians, default 0"),
});
export type ExtrudeProfileCommand = z.infer<typeof ExtrudeProfileCommand>;

export const RevolveProfileCommand = CommandHeader.extend({
  type: z.literal("revolve_profile"),
  entityId: EntityId.describe("ID for the resulting mesh"),
  profileId: EntityId.describe("Source profile entity"),
  angle: z.number().describe("Revolution angle in radians"),
  segments: z.number().int().min(3).max(360).optional().describe("Number of segments, default 32"),
  axis: Vec3.optional().describe("Revolution axis, default [0, 1, 0]"),
  axisOrigin: Vec3.optional().describe("Point on axis, default [0, 0, 0]"),
});
export type RevolveProfileCommand = z.infer<typeof RevolveProfileCommand>;

// --- Modifier Commands (4) ---

export const AddModifierCommand = CommandHeader.extend({
  type: z.literal("add_modifier"),
  entityId: EntityId.describe("Entity to add modifier to"),
  modifier: Modifier.describe("Modifier to add"),
  index: z.number().int().nonnegative().optional().describe("Position in stack, default end"),
});
export type AddModifierCommand = z.infer<typeof AddModifierCommand>;

export const RemoveModifierCommand = CommandHeader.extend({
  type: z.literal("remove_modifier"),
  entityId: EntityId.describe("Entity to remove modifier from"),
  index: z.number().int().nonnegative().describe("Index of modifier to remove"),
});
export type RemoveModifierCommand = z.infer<typeof RemoveModifierCommand>;

export const ReorderModifierCommand = CommandHeader.extend({
  type: z.literal("reorder_modifier"),
  entityId: EntityId.describe("Entity to reorder modifier on"),
  fromIndex: z.number().int().nonnegative().describe("Current index of modifier"),
  toIndex: z.number().int().nonnegative().describe("New index for modifier"),
});
export type ReorderModifierCommand = z.infer<typeof ReorderModifierCommand>;

export const SetModifierParamsCommand = CommandHeader.extend({
  type: z.literal("set_modifier_params"),
  entityId: EntityId.describe("Entity with modifier"),
  index: z.number().int().nonnegative().describe("Index of modifier to update"),
  modifier: Modifier.describe("New modifier params"),
});
export type SetModifierParamsCommand = z.infer<typeof SetModifierParamsCommand>;

// =============================================================================
// Command Union
// =============================================================================

export const Command = z.discriminatedUnion("type", [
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
  SetParamCommand,
  DeleteParamCommand,
  SetConstraintCommand,
  RemoveConstraintCommand,
  SetParentCommand,
  ClearParentCommand,
  SetNameCommand,
  CreateProfileCommand,
  EditProfileCommand,
  ExtrudeProfileCommand,
  RevolveProfileCommand,
  AddModifierCommand,
  RemoveModifierCommand,
  ReorderModifierCommand,
  SetModifierParamsCommand,
]);
export type Command = z.infer<typeof Command>;

/** All command type literals */
export const CommandType = z.enum([
  "create_box",
  "create_sphere",
  "create_cylinder",
  "create_cone",
  "create_torus",
  "translate",
  "rotate",
  "scale",
  "boolean_union",
  "boolean_subtract",
  "boolean_intersect",
  "delete",
  "clone",
  "group",
  "ungroup",
  "extrude",
  "revolve",
  "fillet",
  "chamfer",
  "set_material",
  "checkpoint",
  "set_param",
  "delete_param",
  "set_constraint",
  "remove_constraint",
  "set_parent",
  "clear_parent",
  "set_name",
  "create_profile",
  "edit_profile",
  "extrude_profile",
  "revolve_profile",
  "add_modifier",
  "remove_modifier",
  "reorder_modifier",
  "set_modifier_params",
]);
export type CommandType = z.infer<typeof CommandType>;

// =============================================================================
// Query Schemas (for studio_query)
// =============================================================================

export const GetEntityQuery = z.object({
  type: z.literal("get_entity"),
  entityId: EntityId,
});
export type GetEntityQuery = z.infer<typeof GetEntityQuery>;

export const ListEntitiesQuery = z.object({
  type: z.literal("list_entities"),
  filter: z
    .object({
      types: z.array(PrimitiveType).optional(),
      inGroup: EntityId.optional(),
    })
    .optional(),
});
export type ListEntitiesQuery = z.infer<typeof ListEntitiesQuery>;

export const GetBoundsQuery = z.object({
  type: z.literal("get_bounds"),
  entityIds: z.array(EntityId).optional().describe("Specific entities, or all if omitted"),
});
export type GetBoundsQuery = z.infer<typeof GetBoundsQuery>;

export const GetVolumeQuery = z.object({
  type: z.literal("get_volume"),
  entityId: EntityId,
});
export type GetVolumeQuery = z.infer<typeof GetVolumeQuery>;

export const GetSurfaceAreaQuery = z.object({
  type: z.literal("get_surface_area"),
  entityId: EntityId,
});
export type GetSurfaceAreaQuery = z.infer<typeof GetSurfaceAreaQuery>;

export const GetParamQuery = z.object({
  type: z.literal("get_param"),
  name: ParamName,
});
export type GetParamQuery = z.infer<typeof GetParamQuery>;

export const ListParamsQuery = z.object({
  type: z.literal("list_params"),
});
export type ListParamsQuery = z.infer<typeof ListParamsQuery>;

export const GetConstraintsQuery = z.object({
  type: z.literal("get_constraints"),
  entityId: EntityId,
});
export type GetConstraintsQuery = z.infer<typeof GetConstraintsQuery>;

export const Query = z.discriminatedUnion("type", [
  GetEntityQuery,
  ListEntitiesQuery,
  GetBoundsQuery,
  GetVolumeQuery,
  GetSurfaceAreaQuery,
  GetParamQuery,
  ListParamsQuery,
  GetConstraintsQuery,
]);
export type Query = z.infer<typeof Query>;

// =============================================================================
// Verify Schemas (for studio_verify)
// =============================================================================

export const IsManifoldCheck = z.object({
  type: z.literal("is_manifold"),
  entityId: EntityId,
});
export type IsManifoldCheck = z.infer<typeof IsManifoldCheck>;

export const IsWatertightCheck = z.object({
  type: z.literal("is_watertight"),
  entityId: EntityId,
});
export type IsWatertightCheck = z.infer<typeof IsWatertightCheck>;

export const CheckSelfIntersectionsCheck = z.object({
  type: z.literal("check_self_intersections"),
  entityId: EntityId,
});
export type CheckSelfIntersectionsCheck = z.infer<typeof CheckSelfIntersectionsCheck>;

export const VerifyCheck = z.discriminatedUnion("type", [
  IsManifoldCheck,
  IsWatertightCheck,
  CheckSelfIntersectionsCheck,
]);
export type VerifyCheck = z.infer<typeof VerifyCheck>;

// =============================================================================
// Render Schemas (for studio_render)
// =============================================================================

export const CameraView = z.object({
  position: Vec3.describe("Camera position in meters"),
  target: Vec3.describe("Look-at target in meters"),
  up: Vec3.optional().describe("Up vector, defaults to [0, 1, 0]"),
  fov: z.number().min(1).max(179).optional().describe("Field of view in degrees"),
});
export type CameraView = z.infer<typeof CameraView>;

export const RenderOptions = z.object({
  width: z.number().int().min(1).max(8192).describe("Image width in pixels"),
  height: z.number().int().min(1).max(8192).describe("Image height in pixels"),
  camera: CameraView.optional().describe("Camera settings, auto if omitted"),
  background: Color.optional().describe("Background color"),
  wireframe: z.boolean().optional().describe("Render wireframe overlay"),
  entityIds: z.array(EntityId).optional().describe("Specific entities to render"),
});
export type RenderOptions = z.infer<typeof RenderOptions>;

// =============================================================================
// Export Schemas (for studio_export)
// =============================================================================

export const ExportFormat = z.enum(["gltf", "glb", "stl", "obj", "ply", "step"]);
export type ExportFormat = z.infer<typeof ExportFormat>;

export const ExportOptions = z.object({
  format: ExportFormat,
  entityIds: z.array(EntityId).optional().describe("Specific entities, or all if omitted"),
  binary: z.boolean().optional().describe("Binary format where applicable"),
  includeNormals: z.boolean().optional(),
  includeUVs: z.boolean().optional(),
  includeMaterials: z.boolean().optional(),
});
export type ExportOptions = z.infer<typeof ExportOptions>;

// =============================================================================
// MCP Tool Input/Output Schemas
// =============================================================================

export const StudioRunInput = z.object({
  commands: z.array(Command).min(1).describe("Commands to execute"),
});
export type StudioRunInput = z.infer<typeof StudioRunInput>;

export const StudioRunOutput = z.object({
  success: z.boolean(),
  executed: z.number().int().nonnegative().describe("Number of commands executed"),
  logHash: z.string().describe("Hash of the command log after execution"),
  geoHash: z.string().describe("Hash of the geometry state after execution"),
  errors: z.array(z.object({
    commandId: EntityId,
    message: z.string(),
  })).optional(),
});
export type StudioRunOutput = z.infer<typeof StudioRunOutput>;

export const StudioQueryInput = z.object({
  queries: z.array(Query).min(1).describe("Queries to execute"),
});
export type StudioQueryInput = z.infer<typeof StudioQueryInput>;

export const StudioVerifyInput = z.object({
  checks: z.array(VerifyCheck).min(1).describe("Verification checks to run"),
});
export type StudioVerifyInput = z.infer<typeof StudioVerifyInput>;

export const StudioRenderInput = RenderOptions;
export type StudioRenderInput = z.infer<typeof StudioRenderInput>;

export const StudioExportInput = ExportOptions;
export type StudioExportInput = z.infer<typeof StudioExportInput>;

// =============================================================================
// Document State Types
// =============================================================================

export const EntityState = z.object({
  id: EntityId,
  type: PrimitiveType.or(z.literal("group")).or(z.literal("mesh")),
  transform: z.object({
    position: Vec3,
    rotation: Quaternion,
    scale: Vec3,
  }),
  material: Material.optional(),
  bounds: BoundingBox.optional(),
  parentId: EntityId.optional().describe("Parent group ID"),
});
export type EntityState = z.infer<typeof EntityState>;

export const DocumentState = z.object({
  version: z.number().int().nonnegative(),
  seq: SequenceNumber.describe("Next sequence number"),
  entities: z.record(EntityId, EntityState),
  logHash: z.string().describe("Hash of command log"),
  geoHash: z.string().describe("Hash of geometry state"),
});
export type DocumentState = z.infer<typeof DocumentState>;

// =============================================================================
// Utilities
// =============================================================================

/**
 * Canonical JSON serialization with sorted keys and no extra whitespace.
 * Used for deterministic hashing of commands and state.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_, v) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.keys(v)
        .sort()
        .reduce(
          (sorted, key) => {
            sorted[key] = (v as Record<string, unknown>)[key];
            return sorted;
          },
          {} as Record<string, unknown>
        );
    }
    return v;
  });
}

/** Create a new entity ID (UUID v4) */
export function newEntityId(): EntityId {
  return crypto.randomUUID();
}

/** Create a command ID with timestamp and sequence */
export function newCommandId(): EntityId {
  return crypto.randomUUID();
}

/** Identity quaternion [0, 0, 0, 1] */
export const IDENTITY_QUATERNION: Quaternion = [0, 0, 0, 1];

/** Origin position [0, 0, 0] */
export const ORIGIN: Vec3 = [0, 0, 0];

/** Unit scale [1, 1, 1] */
export const UNIT_SCALE: Vec3 = [1, 1, 1];

/** Up vector (Y-up) [0, 1, 0] */
export const UP: Vec3 = [0, 1, 0];

// =============================================================================
// JSON Schema Export (for MCP)
// =============================================================================

import { zodToJsonSchema } from "zod-to-json-schema";

/**
 * Convert a Zod schema to MCP-compatible JSON Schema.
 * MCP requires inputSchema to have type: "object" at root (no $ref wrapper).
 */
function toMcpSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const result = zodToJsonSchema(schema, {
    $refStrategy: "none",
    target: "jsonSchema7",
  });
  // Remove $schema property as MCP doesn't need it
  if (typeof result === "object" && result !== null) {
    const { $schema: _$schema, ...rest } = result as Record<string, unknown>;
    return rest;
  }
  return result as Record<string, unknown>;
}

export function getJsonSchemas() {
  return {
    studio_run: {
      input: toMcpSchema(StudioRunInput),
      output: toMcpSchema(StudioRunOutput),
    },
    studio_query: {
      input: toMcpSchema(StudioQueryInput),
    },
    studio_verify: {
      input: toMcpSchema(StudioVerifyInput),
    },
    studio_render: {
      input: toMcpSchema(StudioRenderInput),
    },
    studio_export: {
      input: toMcpSchema(StudioExportInput),
    },
    command: zodToJsonSchema(Command, "Command"),
    query: zodToJsonSchema(Query, "Query"),
    verifyCheck: zodToJsonSchema(VerifyCheck, "VerifyCheck"),
  };
}
