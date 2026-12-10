# M2b Demo: Profiles and Modifiers

## Overview

Demonstrates M2b features:
1. **2D Profiles**: Gable-roof profile with peak
2. **Extrude**: Profile extruded to form roof
3. **Array Modifier**: Window arrayed 3x (then 4x) along front wall
4. **Mirror Modifier**: Windows mirrored to back wall
5. **Parametric Rebuild**: Changing profile updates extruded mesh

## House Structure

- Floor: 8x0.2x6m
- Walls: 8x3x6m
- Roof: Gable profile extruded 6.4m
- Windows: 0.8x0.8m, arrayed and mirrored
- Chimney: 0.5x1.2x0.5m

## Changes Demo

| Parameter | Before | After |
|-----------|--------|-------|
| Window array count | 3 | 4 |
| Roof pitch | 1.5m | 2m |

## Contact Sheets

| State | File | Size |
|-------|------|------|
| Before | docs/m2b-before.png | 118.2 KB |
| After | docs/m2b-after.png | 126.9 KB |

## Verification

- Before: 6 warnings, 0 errors
- After: 7 warnings, 0 errors

## Hashes

- Log Hash: `d74de979`
- Geo Hash: `b375cbf6`

## Bevel Approach

The bevel modifier uses a **chamfer-style approach** via bounds expansion.
For a true rounded bevel on manifold geometry, a Minkowski sum with a sphere
would be used, but for M2b we implement a simplified chamfer that:
1. Expands the bounding box by the bevel width
2. Preserves manifold output

This approach is documented as the M2b bevel implementation.
A full Minkowski-based bevel would require manifold-3d integration at render time.
