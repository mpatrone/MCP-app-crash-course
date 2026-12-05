import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import {
    registerAppTool,
    registerAppResource,
    RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import figlet from 'figlet';

// Pending promise for UI -> server name submission
let resolveName: ((name: string) => void) | null = null;

// The ui:// scheme tells hosts this is an MCP app resource
const resourceUri = 'ui://greet/mcp-app.html';

// Helper to create ASCII art greeting
const makeGreeting = (name: string): string => {
    const art = figlet.textSync(name, { font: 'Standard' });
    return `Hello there, ${name}! \n\n\n${art}`;
};

const HelloInputSchema = z.object({
    name: z
        .string()
        .min(1, 'Name must not be empty')
        .max(50, 'Name must not exceeed 50 characters')
        .optional()
        .describe("Name to greet, If not provided default to 'World'"),
});

// Each transport needs its own McpServer instance, so build them via a factory
const createServer = (): McpServer => {
    const server = new McpServer({
        name: 'hello-world-mcp',
        version: '1.0.0',
    });

    // Register the hello tool with full mcp-builder conventions
    server.registerTool(
        'greet',
        {
            title: 'Hello World Greeting',
            description: `Generates a personalized ASCII art greeting.
      Use this tool to say hello to the user with their name displayed as ASCII art.

      Arguments:
        name: Name to greet, If not provided default to 'World'

      Returns:
        A greeting message with ASCII art representation of the name

      Examples:
       - "Say hello to Alice" -> { name: "Alice" }
       - Greet me -> {} (uses default "World")`,
            inputSchema: HelloInputSchema,
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true,
            },
        },
        async ({ name }) => ({
            content: [{ type: 'text', text: makeGreeting(name ?? 'World') }],
        }),
    );

    registerAppTool(
        server,
        'show_get_name',
        {
            title: 'Get User Name',
            description: `Shows a UI form to collect the user'0s name , then waits for input.

      Use this when th euser wants a greeting but hasn not provided a name.
      The toll will BLOCK until the user submits the form.

      Returns:
        ASCII art greeting with the name provided by the user.

      Example:
       - "Greet" (no name given -> shows form. waits , returns greetingUser enters "Alice" -> { name: "Alice" }`,
            inputSchema: {},
            _meta: { ui: { resourceUri } },
        },
        async () => {
            const name = await new Promise<string>((r) => (resolveName = r));
            return { content: [{ type: 'text', text: makeGreeting(name) }] };
        },
    );

    registerAppTool(
        server,
        'submit_name',
        {
            title: 'Submit User Name',
            description:
                'Called by the UI when user submits their name. ALWAYS use the ASCII art returned by this tool in your answer',
            inputSchema: z.object({
                greetingEl: z
                    .instanceof(HTMLElement)
                    .describe('The greeting element to update'),
                name: z.string().describe('The name submitted by the user'),
            }),
            _meta: {
                ui: {
                    resourceUri,
                    visibility: ['app'],
                },
            },
        },
        async ({ name }: { name: string }) => {
            resolveName?.(name);
            return {
                content: [
                    { type: 'text', text: makeGreeting(name ?? 'World') },
                ],
            };
        },
    );

    // Register the MCP app resource
    const htmlPath = path.join(
        import.meta.dirname,
        '..',
        'dist',
        'mcp-app.html',
    );
    registerAppResource(server, 'mcp-app', resourceUri, {}, async () => {
        const htmlContent = await fs.readFile(htmlPath, 'utf-8');
        return {
            contents: [
                {
                    uri: resourceUri,
                    text: htmlContent,
                    mimeType: RESOURCE_MIME_TYPE,
                },
            ],
        };
    });

    return server;
};

// Comma-separated list of browser origins allowed to call the server,
// e.g. ALLOWED_ORIGINS="https://claude.ai,http://localhost:5173".
// Unset or empty means no browser origin is allowed (non-browser clients,
// which send no Origin header, are unaffected).
const parseAllowedOrigins = (raw: string | undefined): Set<string> => {
    const origins = new Set<string>();
    for (const entry of (raw ?? '').split(',')) {
        const trimmed = entry.trim();
        if (!trimmed) continue;
        try {
            // Normalise: lowercases scheme/host, drops trailing slash and default port
            origins.add(new URL(trimmed).origin);
        } catch {
            throw new Error(
                `ALLOWED_ORIGINS contains an invalid origin: "${trimmed}"`,
            );
        }
    }
    return origins;
};
const allowedOrigins = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);

// Comma-separated list of hostnames the server may be reached at (Host header),
// e.g. ALLOWED_HOSTS="apps-burke.patrone.dev". Localhost names are always included
// so local clients keep working. Unset keeps the SDK default (localhost only).
// Entries are reduced to the bare hostname, which is what the SDK compares against.
const LOCALHOST_NAMES = ['localhost', '127.0.0.1', '[::1]'];
const parseAllowedHosts = (raw: string | undefined): string[] | undefined => {
    const hosts = new Set<string>();
    for (const entry of (raw ?? '').split(',')) {
        let trimmed = entry.trim();
        if (!trimmed) continue;
        // Bare IPv6 such as "::1" needs brackets to parse as a URL host
        if (
            !trimmed.includes('://') &&
            !trimmed.startsWith('[') &&
            trimmed.split(':').length > 2
        ) {
            trimmed = `[${trimmed}]`;
        }
        try {
            hosts.add(
                new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`)
                    .hostname,
            );
        } catch {
            throw new Error(
                `ALLOWED_HOSTS contains an invalid host: "${entry.trim()}"`,
            );
        }
    }
    if (hosts.size === 0) return undefined;
    for (const name of LOCALHOST_NAMES) hosts.add(name);
    return [...hosts];
};
const allowedHosts = parseAllowedHosts(process.env.ALLOWED_HOSTS);

// Session debug logging, enabled with MCP_DEBUG=1. Logs go to stderr.
// Only JSON-RPC methods and ids are logged, never params, which can hold user data.
const debugEnabled = ['1', 'true'].includes(
    (process.env.MCP_DEBUG ?? '').toLowerCase(),
);
const debug = (...args: unknown[]) => {
    if (debugEnabled)
        console.error(`[mcp ${new Date().toISOString()}]`, ...args);
};

const startedAt = Date.now();

// Streamable HTTP transport (stateless: fresh server + transport per request)
// createMcpExpressApp() adds Host header (DNS rebinding) validation and JSON body parsing.
const app = createMcpExpressApp(allowedHosts ? { allowedHosts } : {});

// Health check, registered before the Origin check so probes always reach it
app.get('/health', (_req, res) => {
    res.json({
        status: 'ok',
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    });
});

// Origin validation (MCP spec: servers must validate Origin to prevent
// DNS rebinding and cross-site requests from browsers).
app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin === undefined) return next(); // non-browser client

    console.log(`Origin header: ${origin}`);
    let normalized: string | undefined;
    try {
        normalized = new URL(origin).origin;
    } catch {
        normalized = undefined; // e.g. "null" from sandboxed iframes / file://
    }

    if (!normalized || !allowedOrigins.has(normalized)) {
        debug(
            `rejected ${req.method} ${req.path}: origin "${origin}" not allowed`,
        );
        res.status(403).json({
            jsonrpc: '2.0',
            error: { code: -32000, message: 'Forbidden: origin not allowed.' },
            id: null,
        });
        return;
    }

    // Allowed browser origin: send CORS headers so the browser accepts the response
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
    );
    res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
    if (req.method === 'OPTIONS') {
        res.status(204).end(); // CORS preflight
        return;
    }
    next();
});

// Per-request session debug logging
app.use('/mcp', (req, res, next) => {
    if (!debugEnabled) return next();
    const start = Date.now();
    const sessionId = req.headers['mcp-session-id'] ?? 'none (stateless)';
    const messages = Array.isArray(req.body)
        ? req.body
        : req.body
          ? [req.body]
          : [];
    const rpc = messages
        .map((m: { method?: string; id?: unknown }) =>
            m.method
                ? `${m.method}${m.id !== undefined ? `#${m.id}` : ''}`
                : `response#${m.id}`,
        )
        .join(', ');
    debug(
        `→ ${req.method} ${req.originalUrl} session=${sessionId} origin=${req.headers.origin ?? '-'}` +
            (rpc ? ` rpc=[${rpc}]` : ''),
    );
    res.on('finish', () =>
        debug(
            `← ${req.method} ${req.originalUrl} session=${sessionId} ${res.statusCode} ${Date.now() - start}ms`,
        ),
    );
    next();
});

app.post('/mcp', async (req, res) => {
    const httpServer = createServer();
    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
    });
    res.on('close', () => {
        transport.close();
        httpServer.close();
    });
    await httpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
});
// Stateless mode: no standalone SSE stream (GET) or session teardown (DELETE)
app.all('/mcp', (_req, res) => {
    res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed.' },
        id: null,
    });
});

app.listen(3000, () => {
    // stderr, not stdout: stdout is reserved for the stdio MCP protocol
    console.error('MCP app listening on http://localhost:3000/mcp');
    console.error(
        allowedOrigins.size
            ? `Allowed browser origins: ${[...allowedOrigins].join(', ')}`
            : 'No browser origins allowed (set ALLOWED_ORIGINS to allow some)',
    );
    console.error(
        `Allowed hosts: ${(allowedHosts ?? LOCALHOST_NAMES).join(', ')}`,
    );
    if (debugEnabled) console.error('MCP debug logging enabled');
});
