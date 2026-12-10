# Plinth

**A lightweight, agent-first 3D modeling and world-building studio driven over MCP.**

Plinth is designed from the ground up for AI agents. Instead of a traditional GUI, it exposes a comprehensive API via the [Model Context Protocol (MCP)](https://modelcontextprotocol.io/), making it a natural fit for LLM-powered workflows. Think of it as a Blender alternative that speaks agent-native.

## Quickstart

### Installation

```bash
# Clone the repository
git clone https://github.com/GwillyMane/plinth.git
cd plinth

# Install dependencies
pnpm install

# Build all packages
pnpm -r build
```

### Running the MCP Server

```bash
# Start the MCP server (stdio)
cd packages/mcp
npx tsx src/cli.ts
```

### MCP Client Configuration

Add to your Claude Desktop or Cursor config file:

**macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
**Windows**: `%APPDATA%/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "plinth": {
      "command": "npx",
      "args": ["tsx", "/path/to/plinth/packages/mcp/src/cli.ts"]
    }
  }
}
```

For Cursor, add to your `.cursor/mcp.json`:

```json
{
  "servers": {
    "plinth": {
      "command": "npx",
      "args": ["tsx", "/path/to/plinth/packages/mcp/src/cli.ts"]
    }
  }
}
```

### Available Tools

| Tool | Description |
|------|-------------|
| `studio_run` | Execute commands that modify the document (create_box, translate, etc.) |
| `studio_query` | Query document state (entity count, bounds, volume, etc.) |
| `studio_verify` | Run verification checks (floating, interpenetration, scale, etc.) |
| `studio_render` | Render a 2x2 contact sheet with front/right/top ortho views + perspective |
| `studio_export` | Export to file formats (GLB, glTF) |

### Example Output

The `studio_render` tool generates a 1024×1024 contact sheet with four views:
- Front ortho (top-left)
- Right ortho (top-right)
- Top ortho (bottom-left)
- Perspective at 35° FOV, 45° azimuth, 30° elevation (bottom-right)

**Before fixes** (with `highlightIssues: true` to show verification findings in red):

![Before contact sheet](docs/house-before.png)

**After fixes**:

![After contact sheet](docs/house-after.png)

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
