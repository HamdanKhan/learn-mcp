import { mcpHandler } from "../src/server";
import { toAuthInfo, type Identity } from "../src/identity";

// Every 2026-07-28 request carries its own protocol version and client
// capabilities, in a header and in _meta, because there is no handshake.
const PROTOCOL_VERSION = "2026-07-28";
const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

/** The signed-in user most tests act as. */
export const alice: Identity = { userId: "user-alice", orgId: "org-acme", role: "admin" };

let nextId = 1;

/**
 * Sends one JSON-RPC request to the MCP server as a signed-in user and returns its result.
 *
 * The real /mcp route verifies an OAuth token first (tested in auth.test.ts).
 * Here we skip the token and hand the server an identity directly, exactly as
 * that route does after it has verified one, so tests can act as any user.
 */
// Results are typed as any on purpose: tests poke at many result shapes,
// and an unexpected shape simply fails the assertion.
export async function rpc(method: string, params: Record<string, unknown> = {}, name?: string, as: Identity = alice): Promise<any> {
  const request = new Request("http://localhost:5173/mcp", {
    method: "POST",
    headers: {
      // The handler checks the Host header (DNS-rebinding protection), and a Request built in code has none.
      host: "localhost:5173",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": PROTOCOL_VERSION,
      "mcp-method": method,
      ...(name ? { "mcp-name": name } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params: { ...params, _meta: META } }),
  });
  const response = await mcpHandler.fetch(request, { authInfo: toAuthInfo("test-token", { sub: as.userId }, as) });
  if (response.status !== 200) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  const body = (await response.json()) as { result?: unknown; error?: unknown };
  if (body.error) throw new Error(JSON.stringify(body.error));
  return body.result;
}

/** Calls one tool, as alice unless another user is given. Returns the tool result (check isError for tool errors). */
export function callTool(name: string, args: Record<string, unknown>, as: Identity = alice): Promise<any> {
  return rpc("tools/call", { name, arguments: args }, name, as);
}
