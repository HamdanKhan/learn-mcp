import type { AuthInfo } from "@modelcontextprotocol/server";
import type { JWTPayload } from "jose";
import { ORG_CLAIM, ROLES, type Role } from "./auth-options";

/** Who is calling: everything a tool may trust about the caller. */
export interface Identity {
  userId: string;
  /** The company chosen when the user connected, from the verified token. */
  orgId: string;
  /** The user's role in that company, looked up in D1 on this request. */
  role: Role;
}

/** Why a request with a valid token is still refused. */
export class IdentityError extends Error {}

/**
 * Turns verified token claims into an Identity. The user and company come only
 * from the token (never from a tool argument). The role is read from the
 * membership table on every request, so removing or demoting someone takes
 * effect on their very next call.
 */
export async function resolveIdentity(claims: JWTPayload, db: D1Database): Promise<Identity> {
  const userId = claims.sub;
  const orgId = claims[ORG_CLAIM];
  if (typeof userId !== "string" || typeof orgId !== "string") {
    throw new IdentityError("The token does not name a user and a company. Reconnect the server to sign in again.");
  }
  const row = await db
    .prepare("SELECT role FROM member WHERE userId = ? AND organizationId = ?")
    .bind(userId, orgId)
    .first<{ role: string }>();
  if (!row) throw new IdentityError("You are no longer a member of this company. Ask an admin, or reconnect and pick another company.");
  // Better Auth stores roles as text; anything unexpected is treated as the least powerful role.
  const role: Role = (ROLES as readonly string[]).includes(row.role) ? (row.role as Role) : "member";
  return { userId, orgId, role };
}

/*
HTTP request
  -> requireMcpAuth verifies token
  -> resolveIdentity reads user/company from claims
  -> resolveIdentity checks membership and role in D1
  -> toAuthInfo adds the identity to MCP auth information
  -> MCP tools handle the request using that identity
*/

/** Packs the identity into the SDK's AuthInfo, which reaches the server factory. */
export function toAuthInfo(token: string, claims: JWTPayload, identity: Identity): AuthInfo {
  const scope = typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : [];
  const clientId = typeof claims.azp === "string" ? claims.azp : typeof claims.client_id === "string" ? claims.client_id : "unknown";
  return {
    token,
    clientId,
    scopes: scope,
    ...(typeof claims.exp === "number" ? { expiresAt: claims.exp } : {}),
    extra: { identity },
  };
}

/** Reads the Identity back out of AuthInfo inside the server factory. */
export function identityFrom(authInfo: AuthInfo | undefined): Identity {
  const identity = authInfo?.extra?.identity as Identity | undefined;
  if (!identity) throw new IdentityError("No signed-in user on this request.");
  return identity;
}
