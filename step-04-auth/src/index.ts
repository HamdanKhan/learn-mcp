import { env } from "cloudflare:workers";
import { requireMcpAuth } from "@better-auth/mcp";
import { auth } from "./auth";
import { consentPage, loginPage, selectCompanyPage } from "./auth-pages";
import { IdentityError, resolveIdentity, toAuthInfo } from "./identity";
import { mcpHandler } from "./server";

// This file is the Worker's front door: it routes each request.
// /mcp is protected by OAuth; the MCP server itself is in src/server.ts.

// The MCP endpoint's public address. Every access token must be issued for
// exactly this resource (its "audience"), or it is refused.
const resource = `${env.BETTER_AUTH_URL.replace(/\/$/, "")}/mcp`;

/** A JSON-RPC error response for a signed-in caller who is still not allowed in. */
function forbidden(message: string): Response {
  return Response.json({ jsonrpc: "2.0", error: { code: -32001, message }, id: null }, { status: 403 });
}

// requireMcpAuth checks the bearer token on every /mcp request: its signature
// (against our own JWT keys), issuer, audience and expiry. With no valid token
// it answers 401 with a WWW-Authenticate header pointing to
// /.well-known/oauth-protected-resource, which is how Claude and ChatGPT find
// where to sign the user in.
const protectedMcp = requireMcpAuth(
  auth,
  async (request, claims) => {
    try {
      const identity = await resolveIdentity(claims, env.AUTH_DB);
      const token = request.headers.get("authorization")?.replace(/^(Bearer|DPoP)\s+/i, "") ?? "";
      return await mcpHandler.fetch(request, { authInfo: toAuthInfo(token, claims, identity) });
    } catch (error) {
      if (error instanceof IdentityError) return forbidden(error.message);
      throw error;
    }
  },
  { resource },
);

/** Lets browser-based clients (like the MCP Inspector) read a 401 and its WWW-Authenticate header. */
function withCors(response: Response): Response {
  if (response.headers.has("access-control-allow-origin")) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-expose-headers", "WWW-Authenticate, mcp-session-id");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    switch (url.pathname) {
      case "/mcp":
        // CORS preflight carries no token, so let the MCP handler answer it.
        if (request.method === "OPTIONS") return mcpHandler(request, env, ctx);
        return withCors(await protectedMcp(request));
      case "/login":
        return loginPage();
      case "/select-company":
        return selectCompanyPage();
      case "/consent":
        return consentPage(url);
    }
    // Better Auth serves its API under /api/auth (sign-in, OAuth, JWKS) and the
    // discovery documents under /.well-known/ (protected-resource metadata and
    // authorization-server metadata).
    if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/.well-known/")) {
      return auth.handler(request);
    }
    return new Response("Not found. The MCP endpoint is /mcp.", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
