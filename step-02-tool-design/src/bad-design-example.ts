import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// ⚠️ A DELIBERATELY BAD tool, kept only to compare against the real notes
// tools in index.ts. It is never registered, so the deployed server doesn't
// offer it. See TOOL-DESIGN-COMPARISON.md for what is wrong with it.

let memory: Record<string, string> = {}; // bad: state in the Worker's memory

export function registerBadNotesTool(server: McpServer): void {
  server.registerTool(
    "notes", // bad: vague name, no verb, doesn't use the user's words
    {
      // bad: no description, so the model has to guess when and how to call it
      inputSchema: z.object({
        action: z.string(), // bad: free text instead of an enum, and reads mixed with deletes
        data: z.any(), // bad: any shape at all, no limits
      }),
      // bad: no annotations, so the host must assume the worst for every call
    },
    async ({ action, data }) => {
      if (action === "add") memory[String(Date.now())] = String(data);
      if (action === "del") delete memory[String(data)];
      if (action === "clear") memory = {}; // bad: a hidden "delete everything"
      // bad: one big JSON string, no structured content, no summary,
      // and an unknown action silently "succeeds"
      return { content: [{ type: "text", text: JSON.stringify(memory) }] };
    },
  );
}
