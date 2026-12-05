import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import figlet from "figlet";
// Create MCP server instance
const server = new McpServer({
    name: "hello-world-mcp",
    version: "1.0.0"
});
// The ui:// scheme tells hosts this is an MCP app resource
const resourceUri = "ui://greet/mcp-app.html";
// Helper to create ASCII art greeting
const makeGreeting = (name) => {
    const art = figlet.textSync(name, { font: "Standard" });
    return `Hello there, ${name}! \n\n\n${art}`;
};
const HelloInputSchema = z.object({
    name: z.string()
        .min(1, "Name must not be empty")
        .max(50, "Name must not exceeed 50 characters")
        .optional()
        .describe("Name to greet, If not provided default to 'World'")
});
// Register the hello tool with full mcp-builder conventions
server.registerTool("greet", {
    title: "Hello World Greeting",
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
        openWorldHint: true
    },
}, async ({ name }) => ({
    content: [{ type: "text", text: makeGreeting(name ?? "World") }]
}));
registerAppTool(server, "show_get_name", {
    title: "Get User Name",
    description: `Shows a UI form to collect the user'0s name , then waits for input.
  
  Use this when th euser wants a greeting but hasn not provided a name.
  The toll will BLOCK until the user submits the form.
  
  Returns:
    ASCII art greeting with the name provided by the user.
  
  Example:
   - "Greet" (no name given -> shows form. waits , returns greetingUser enters "Alice" -> { name: "Alice" }`,
    inputSchema: {},
    _meta: { ui: { resourceUri } }
}, async () => {
    return { content: [] };
});
// Register the MCP app resource  
const htmlPath = path.join(import.meta.dirname, "..", "dist", "mcp-app.html");
registerAppResource(server, "mcp-app", resourceUri, {}, async () => {
    const htmlContent = await fs.readFile(htmlPath, "utf-8");
    return {
        contents: [{ uri: resourceUri, text: htmlContent, mimeType: RESOURCE_MIME_TYPE }]
    };
});
// Connect via stdio transport
const transport = new StdioServerTransport();
await server.connect(transport);
