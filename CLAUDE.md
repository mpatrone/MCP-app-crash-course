# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A small MCP server (`src/index.ts`) that returns figlet ASCII-art greetings, plus an **MCP App**: an HTML form (`mcp-app.html` + `src/mcp-app.ts`) that the host renders inline to ask the user for their name. The server is served over **Streamable HTTP** at `http://localhost:3000/mcp`.

## Commands

Bun is used for installs and scripts (`bun.lock`); Node runs the built server. There are no tests and no linter configured. `bun run build:ts` (tsc) is the only type check.

```sh
bun install
bun run build      # Vite: bundles mcp-app.html + src/mcp-app.ts into a single file, dist/mcp-app.html
bun run build:ts   # tsc: compiles src/*.ts to dist/ (the server is dist/index.js)
node dist/index.js # run the server on :3000
bun run dev        # tsx watch src/index.ts (still serves dist/mcp-app.html, so run `build` first)
```

**Build order matters:** run `build` before `build:ts`. Vite empties `dist/` before writing, so running it after `tsc` deletes the compiled server.

Quick manual check (stateless, so no session handshake is needed):
```sh
curl -X POST http://localhost:3000/mcp -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Architecture

### Server (`src/index.ts`)

- **`createServer()` factory:** all tools and the `ui://` resource are registered inside it. An `McpServer` can only be connected to one transport, so each HTTP request gets a fresh server and a `StreamableHTTPServerTransport` with `sessionIdGenerator: undefined` (stateless mode). `GET` and `DELETE` on `/mcp` return 405.
- **Cross-tool state at module level:** `show_get_name` blocks on a promise whose resolver is stored in the module-level `resolveName`. `submit_name`, which runs in a *different* request and server instance, resolves it. Keep this state outside `createServer()`, or the two tools can't reach each other. It is a single slot, so concurrent `show_get_name` calls overwrite each other.
- **Tool visibility:** `submit_name` has `_meta.ui.visibility: ['app']`, so only the UI calls it, never the model. `show_get_name` links to the UI through `_meta.ui.resourceUri = 'ui://greet/mcp-app.html'`.
- **UI resource:** the handler reads `dist/mcp-app.html` from disk on each request, so the Vite build must exist even when running from source.
- **Express middleware order:** `createMcpExpressApp()` (Host-header check + JSON body parsing) → `GET /health` → Origin check + CORS → `/mcp` debug logging → `/mcp` routes. `/health` comes before the Origin check on purpose, but it is still subject to the Host check.
- **stdout vs stderr:** log with `console.error` (stderr), not `console.log`. This keeps the server compatible if it is switched back to stdio.

### Environment variables

| Variable | Effect |
|---|---|
| `ALLOWED_HOSTS` | Comma-separated hostnames accepted in the `Host` header (normalised to a bare hostname; localhost names are always added). Unset means localhost only, so a deployment behind a domain (e.g. `apps-burke.patrone.dev`) **must** set this or every request gets a 403. |
| `ALLOWED_ORIGINS` | Comma-separated browser origins allowed to call the server (these also get CORS headers). Requests without an `Origin` header (non-browser clients) are always allowed. Unset means no browser origin is allowed. |
| `MCP_DEBUG=1` | Per-request logs on stderr: JSON-RPC method and id, origin, status, timing. Params are never logged. |

The port is fixed at 3000.

### UI (`mcp-app.html` + `src/mcp-app.ts`)

- Built by Vite with `vite-plugin-singlefile` into one self-contained `dist/mcp-app.html`. The entry is chosen via `INPUT=mcp-app.html` in the `build` script.
- Uses the `App` client from `@modelcontextprotocol/ext-apps`. It talks to the **host** over postMessage, not to the server directly, and calls `submit_name` via `app.callServerTool(...)`.
- Styled with the classless Pico CSS theme (`pico.classless.slate.css`).

### MCP client config (`.mcp.json`)

`greeter` points at the local HTTP server and `remote-greeter` at the deployed one. With `"type": "http"`, Claude Code only connects and does **not** start the process, so start `node dist/index.js` first.

## Gotchas

- `src/index.js` and `src/mcp-app.js` are stale compiled leftovers (the old stdio version), not sources. Edit the `.ts` files. `index.html`, `src/style.css` and `src/assets/` are unused Vite template files.
- `README.md` still describes the stdio transport and is out of date on how the server runs.
