# Plinth Agent Run Log

**Timestamp:** 2026-12-10T04:29:19.930Z

## Brief

Build two versions of an 8x3x6m house to demonstrate detect-and-fix workflow:

1. **Flawed House** (before): Roof floating 1m above walls, window 2 offset 15cm from wall
2. **Fixed House** (after): Same design but with correct geometry

This approach builds the fixed house from scratch with correct positions
rather than trying to modify boolean results (which are static meshes).

## Flawed House Verification

- Warnings: 1
- Errors: 0
- Roof floating detected: ✅

## Fixed House Verification

- Warnings: 0
- Errors: 0
- Status: ✅ CLEAN

## Final Verification Summary

| Metric | Value |
|--------|-------|
| Entity Count | 12 |
| Warnings | 0 |
| Errors | 0 |
| Info | 0 |
| Status | ✅ CLEAN |

**Result:** ✅ Fixed house verifies clean (M1 done gate passed)

## Images

- **before:** `docs/house-before.png` (184.5 KB)
- **after:** `docs/house-after.png` (179.3 KB)

## GLB Export

- Size: 15596 bytes
- Hash: fb57652e

## Schema/Description Changes

- JSON schema uses `$refStrategy: 'none'` for MCP compatibility  
- `studio_render` only highlights warning/error findings (not info)
- Contact sheet labels show name + short ID

## Confusion Points

1. `suggestedFix` for floating moves to ground, not to correct architectural position
2. Child entities (chimney) don't auto-move with parent (roof)
3. MCP inputSchema requires `type: "object"` at root level
