# apps-burke: Greeter MCP App

A [Model Context Protocol](https://modelcontextprotocol.io) server that greets the user with ASCII art (made with [figlet](https://github.com/patorjk/figlet.js)). It also includes an **MCP App**: an HTML form that the host (for example Claude) renders inline to ask for the user's name.

The server runs over **Streamable HTTP**, not stdio. It is reachable locally at `http://localhost:3000/mcp` and publicly at `https://apps-burke.patrone.dev/mcp` through a Cloudflare Tunnel.

## Tools

| Tool | Visible to | Description |
|------|------------|-------------|
| `greet` | Model | Returns a greeting with the name drawn as ASCII art. Takes an optional `name` (1–50 characters). The default is `World`. |
| `show_get_name` | Model | Opens a form that asks the user for their name. The tool call **waits** until the form is submitted, then returns the ASCII art greeting. |
| `submit_name` | App only | The form calls this tool when the user submits. It passes the name back to the waiting `show_get_name` call. |

### How `show_get_name` works

1. The model calls `show_get_name`. The tool's `_meta.ui.resourceUri` points to `ui://greet/mcp-app.html`, so the host loads and displays the bundled HTML form.
2. On the server, the tool handler waits on a pending promise.
3. The user enters a name and clicks **Say Hello**. The app calls `submit_name` through `app.callServerTool(...)`.
4. `submit_name` resolves the pending promise and returns the ASCII art greeting to the form.

`show_get_name` is a separate request, so it needs a server-side slot for the pending promise. This is a single slot, so only one `show_get_name` call should be waiting at a time.

## Architecture

```
Claude (host) ──HTTPS──▶ Cloudflare edge ──Tunnel──▶ cloudflared ──HTTP──▶ localhost:3000/mcp (Express + MCP SDK)
```

- **Transport:** Streamable HTTP, stateless. Each request gets a fresh `McpServer` and transport. `GET` and `DELETE` on `/mcp` return `405`.
- **Endpoints:** `POST /mcp` (MCP), `GET /health` (status and uptime).
- **Security:** the server checks the `Host` header (DNS rebinding protection) and the `Origin` header (browser requests only). Only origins listed in `ALLOWED_ORIGINS` get CORS headers.
- **Logging:** logs go to stderr. Set `MCP_DEBUG=1` to log each request's JSON-RPC method, id, origin, status and timing. Params are never logged.

## Public access with Cloudflare Tunnel

The public URL `https://apps-burke.patrone.dev/mcp` is routed to the local server through a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/):

- `cloudflared` runs on the same machine as the server and makes an outbound connection to Cloudflare. No ports are opened on the router or firewall.
- The tunnel's ingress rule sends requests for `apps-burke.patrone.dev` to `http://localhost:3000`.
- Cloudflare terminates TLS, so the public endpoint is HTTPS with a certificate that Cloudflare issues and renews automatically. The local server speaks plain HTTP.
- Caching: Cloudflare does not cache `POST` requests, so MCP traffic always reaches the server. Static assets (such as `/health`, if you add a cache rule for it) can be cached at the edge with a cache rule, but none are configured by default.

Because the public hostname is not `localhost`, set `ALLOWED_HOSTS` and `ALLOWED_ORIGINS` as described below, or requests will be rejected.

## Requirements

- [Bun](https://bun.sh) to install dependencies and run the build scripts
- [Node.js](https://nodejs.org) to run the server
- [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) if you want the public URL

## Install

```sh
bun install
```

## Build

Run the two steps in this order:

```sh
bun run build      # Vite: bundles mcp-app.html + src/mcp-app.ts into a single file, dist/mcp-app.html
bun run build:ts   # tsc: compiles src/index.ts (the server) to dist/index.js
```

Vite empties `dist/` before it writes its output. If you run `build` after `build:ts`, it deletes the compiled server.

## Configuration

| Variable | Effect |
|----------|--------|
| `ALLOWED_HOSTS` | Comma-separated hostnames accepted in the `Host` header. Localhost names are always accepted. Unset means localhost only, so set this to `apps-burke.patrone.dev` for the public URL. |
| `ALLOWED_ORIGINS` | Comma-separated browser origins allowed to call the server (for example `https://apps-burke.patrone.dev`). Requests with no `Origin` header (non-browser clients) are always allowed. Unset means no browser origin is allowed. |
| `MCP_DEBUG` | Set to `1` to log each request to stderr. |

The port is fixed at `3000`.

## Run

Start the server in a terminal you will keep open:

```sh
ALLOWED_HOSTS=localhost,apps-burke.patrone.dev \
ALLOWED_ORIGINS=http://localhost:3000,https://apps-burke.patrone.dev \
node dist/index.js
```

On Windows PowerShell, set the variables with `$env:ALLOWED_HOSTS = "..."` first.

Check that it is running:

```sh
curl http://localhost:3000/health
```

For development, run the TypeScript source with automatic reloads. It still serves `dist/mcp-app.html`, so run `build` first:

```sh
bun run dev        # tsx watch src/index.ts
```

Then start the tunnel so the public hostname routes to the server:

```sh
cloudflared tunnel run <your-tunnel-name>
```

## Connect a client

[.mcp.json](.mcp.json) defines two entries:

| Entry | URL | Use |
|-------|-----|-----|
| `greeter` | `http://localhost:3000/mcp` | Local development. The server must already be running. |
| `apps-burke` | `https://apps-burke.patrone.dev/mcp` | The public deployment through the tunnel. |

With `"type": "http"`, Claude Code connects to the URL and does not start the server. Start `node dist/index.js` (or the tunnel) first.

To test the endpoint without a client, send a request. It is stateless, so no session handshake is needed:

```sh
curl -X POST http://localhost:3000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Example prompts

- "Say hello to Alice" calls `greet` with `{ "name": "Alice" }`
- "Greet me" calls `greet` with `{}` and greets `World`
- "Greet me, but ask for my name first" calls `show_get_name`, which shows the form

## Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| `ECONNREFUSED` on `localhost:3000` | The server isn't running. Start `node dist/index.js`. |
| `502 Bad Gateway` on the public URL | The tunnel is up but the server isn't running on port 3000. |
| `403` on every request | `ALLOWED_HOSTS` or `ALLOWED_ORIGINS` doesn't include the hostname or origin you're using. |
| Form doesn't update after a code change | The host caches the `ui://` resource. Start a new conversation or hard-refresh the page (for example on claude.ai). |

## Project layout

```
.mcp.json                 MCP client configuration (local and public endpoints)
mcp-app.html              HTML for the name form (the Vite entry point)
src/index.ts              MCP server: HTTP transport, tools, ui:// resource
src/mcp-app.ts            Client-side app logic (ext-apps `App`)
vite.config.js            Single-file bundle config (vite-plugin-singlefile)
tsconfig.json             TypeScript config for the server build
pico.classless.slate.css  Pico CSS theme used by the form
dist/                     Build output (git-ignored)
```

## Tech stack

- `@modelcontextprotocol/sdk`: MCP server and Streamable HTTP transport
- `@modelcontextprotocol/ext-apps`: MCP Apps (UI resources, `registerAppTool`, `App` client)
- `express`: HTTP server
- `figlet`: ASCII art
- `zod`: input validation
- Vite + `vite-plugin-singlefile`: bundles the UI into one self-contained HTML file
- [Pico CSS](https://picocss.com): classless styling for the form
- Cloudflare Tunnel: public HTTPS endpoint with no open inbound ports
