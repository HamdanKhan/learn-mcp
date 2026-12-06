import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// The factory builds a brand-new MCP server for every single request.
// Nothing from one request survives into the next, so any copy of the
// Worker, anywhere in the world, can answer any call.
function createServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-01", version: "0.1.0" });

  server.registerTool(
    "greet",
    {
      title: "Greet someone",
      // The description is a prompt for the model: it decides when to call the tool.
      description:
        "Say a friendly hello to a person by name. Use this when the user asks you to greet, welcome or say hi to someone.",
      inputSchema: z.object({
        name: z.string().trim().min(1).max(100).describe("The person's name, for example \"Hamdan\"."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ name }) => ({
      content: [{ type: "text", text: `Hello, ${name}! 👋 Welcome to Stockroom.` }],
    }),
  );

  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Get the current date and time. Use this when the user asks what time or date it is, optionally in a specific city's timezone.",
      inputSchema: z.object({
        timezone: z
          .string()
          .max(64)
          .optional()
          .describe("An IANA timezone such as \"Asia/Karachi\" or \"Europe/London\". Defaults to UTC."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ timezone }) => {
      const zone = timezone ?? "UTC";
      try {
        const time = new Intl.DateTimeFormat("en-GB", {
          dateStyle: "full",
          timeStyle: "long",
          timeZone: zone,
        }).format(new Date());
        return { content: [{ type: "text", text: `It is ${time} in ${zone}.` }] };
      } catch {
        // A clear, recoverable error: the model can fix the input and try again.
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `"${zone}" is not a valid IANA timezone. Try one like "Asia/Karachi" or "America/New_York".`,
            },
          ],
        };
      }
    },
  );

  return server;
}

// The handler holds no request data, so it is safe to create it once,
// when the Worker starts. It serves Streamable HTTP at /mcp.
const mcpHandler = createMcpHandler(createServer);

export default {
  fetch(request, env, ctx) {
    return mcpHandler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
