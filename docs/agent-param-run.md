# M2a Parametric House Agent Run

## Overview

Demonstrates M2a parametric modeling features:
1. **Named Parameters**: `wall_height` parameter stored on document
2. **Placement Constraints**: roof attached to walls (face-to-face), chimney attached to roof
3. **Parenting/Attachment**: chimney is parented to roof, moves when roof moves
4. **Automatic Constraint Resolution**: when walls change, roof repositions via attach constraint

## House Structure

```
  [chimney]        0.5 x 0.8 x 0.5 m
  [roof]           8 x 0.3 x 6 m
  [walls]          8 x {wall_height} x 6 m
  [floor]          8 x 0.2 x 6 m
  ─────────────── ground (Y=0)
```

## Initial State (wall_height = 3m)

| Entity   | Y Range        | Notes |
|----------|----------------|-------|
| Floor    | [0.00, 0.20]   | On ground |
| Walls    | [0.20, 3.20]   | 3m tall |
| Roof     | [3.20, 3.50]   | Attached to walls top |
| Chimney  | [3.50, 4.30]   | Attached to roof top, parented to roof |

**Verification**: 0 warnings, 0 errors ✓

## After Parameter Change (wall_height = 4m)

| Entity   | Y Range        | Notes |
|----------|----------------|-------|
| Floor    | [0.00, 0.20]   | Unchanged |
| Walls    | [0.20, 4.20]   | Now 4m tall |
| Roof     | [4.20, 4.50]   | Moved up via attach constraint |
| Chimney  | [4.50, 5.30]   | Moved up with roof (parenting + constraint) |

**Verification**: 0 warnings, 0 errors ✓

## Constraint Relationships

```
floor
  └─ walls (on floor)
       └─ roof (attach: bottom → walls.top)
            └─ chimney (attach: bottom → roof.top, parent: roof)
```

## Contact Sheets

| State | File | Size |
|-------|------|------|
| Before (3m) | docs/param-before.png | 118.6 KB |
| After (4m) | docs/param-after.png | 116.0 KB |

## Hashes

- Log Hash: `8b35a85e`
- Geo Hash: `350be97c`

## Commands Used

1. `set_param` - Set wall_height = 3
2. `create_box` - Create floor, walls, roof, chimney
3. `set_name` - Name each entity
4. `set_constraint` - Attach roof to walls, chimney to roof
5. `set_parent` - Parent chimney to roof
6. `set_param` - Change wall_height to 4
7. `delete` + `create_box` - Rebuild walls at new height
8. `set_constraint` - Re-attach roof to new walls
