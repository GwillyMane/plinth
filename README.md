# Plinth

**A lightweight, agent-first 3D modeling and world-building studio driven over MCP.**

Plinth is designed from the ground up for AI agents. Instead of a traditional GUI, it exposes a comprehensive API via the [Model Context Protocol (MCP)](https://modelcontextprotocol.io/), making it a natural fit for LLM-powered workflows. Think of it as a Blender alternative that speaks agent-native.

## Philosophy

- **Agent-first**: Every operation is exposed via MCP stdio protocol
- **Deterministic**: Same inputs produce identical outputs (hashed GLB exports)
- **Verifiable**: Built-in verification at every step
- **Lightweight**: No heavy runtime dependencies; runs headless

## Coordinate System

- Units: **meters**
- Up axis: **Y-up**
- Handedness: **right-handed**

## Packages

| Package | Description |
|---------|-------------|
| `@plinth/schema` | Zod command/result schemas, entity IDs, canonical JSON |
| `@plinth/kernel` | Manifold-3d WASM wrapper for CSG operations |
| `@plinth/core` | Document model, event bus, undo/redo, checkpoints |
| `@plinth/verify` | Geometry and document verification |
| `@plinth/export` | Deterministic GLB/glTF export |
| `@plinth/render` | Three.js rendering with Playwright driver |
| `@plinth/mcp` | MCP stdio server |
| `@plinth/cli` | CLI for replay, validate, hash |

## Development

```bash
# Install dependencies
pnpm install

# Type check
pnpm typecheck

# Run tests
pnpm test

# Lint
pnpm lint
```

## License

MIT License - see [LICENSE](LICENSE) for details.

## Acknowledgments

Plinth is inspired by ideas in [Sculta](https://github.com/wrong-nebula/sculta) (GPL-3.0 licensed), but contains no Sculta code. Plinth is an independent, clean-room implementation under the MIT license.

See [NOTICE](NOTICE) for third-party license information.
