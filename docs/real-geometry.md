# Real Geometry Demo

## Overview

This demo shows real manifold-3d geometry evaluation with:
- Boolean subtractions for door and window openings
- Volume computation from real meshes
- Performance metrics

## House Structure

| Entity | Dimensions | Volume |
|--------|------------|--------|
| Floor | 8×0.2×6m | 9.6000 m³ |
| Walls (final) | 8×3×6m with openings | 142.8600 m³ |
| Roof | 8.5×0.5×6.5m | 27.6250 m³ |
| Chimney | 0.5×1.2×0.5m | 0.3000 m³ |

## Boolean Operations

- Door opening: 1.2×2.2×0.5m subtracted from front wall
- Window 1: 0.8×0.8×0.5m subtracted from front wall
- Window 2: 0.8×0.8×0.5m subtracted from front wall
- Window 3: 0.8×0.8×0.5m subtracted from back wall

## Performance

- Evaluation time: 44.68ms
- Entities evaluated: 10

## Hashes

- Log Hash: `9f94404d`
- Geo Hash: `615f7e90`

## Verification

- Total findings: 13
- Errors: 0
- Warnings: 13

## Contact Sheet

![Real Geometry](real-geometry.png)
