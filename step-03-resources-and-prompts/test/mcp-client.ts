import { exports } from "cloudflare:workers";

// Every 2026-07-28 request carries its own protocol version and client
// capabilities, in a header and in _meta, because there is no handshake.
const PROTOCOL_VERSION = "2026-07-28";
const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

let nextId = 1;

// Results are typed as any on purpose: tests poke at many result shapes,
// and an unexpected shape simply fails the assertion.
/** Sends one JSON-RPC request to the Worker's /mcp endpoint and returns its result. */
export async function rpc(method: string, params: Record<string, unknown> = {}, name?: string): Promise<any> {
  // cf's generated types mark the default export as optional, so check it once.
  const worker = exports.default;
  if (!worker) throw new Error("The Worker has no default export.");
  const response = await worker.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": PROTOCOL_VERSION,
      "mcp-method": method,
      ...(name ? { "mcp-name": name } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params: { ...params, _meta: META } }),
  });
  if (response.status !== 200) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  const body = (await response.json()) as { result?: unknown; error?: unknown };
  if (body.error) throw new Error(JSON.stringify(body.error));
  return body.result;
}

/** Calls one tool. Returns the tool result (check isError for tool errors). */
export function callTool(name: string, args: Record<string, unknown>): Promise<any> {
  return rpc("tools/call", { name, arguments: args }, name);
}
