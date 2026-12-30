import type { BetterAuthOptions } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

// This file has no Cloudflare imports on purpose: the Worker uses it (src/auth.ts)
// and so does Better Auth's schema generator, which runs in Node (auth.cli.ts).
// One list of plugins for both means the D1 tables always match the code.

/** The custom claim in every access token that names the company the user chose when they connected. */
export const ORG_CLAIM = "https://stockroom.app/claims/org";

/** The two roles a company member can have. A company's creator is its first admin. */
export const ROLES = ["member", "admin"] as const;
export type Role = (typeof ROLES)[number];

export interface AuthSettings {
  /** The D1 database (or, for the schema generator, any database Better Auth accepts). */
  database: BetterAuthOptions["database"];
  /** At least 32 random characters. Signs cookies and the signed OAuth query. */
  secret: string;
  /** The Worker's public origin, e.g. https://learn-mcp-step-05.<you>.workers.dev */
  origin: string;
  /** How the auth server fetches a client's Client ID Metadata Document (src/cimd-fetch.ts). */
  fetchClientMetadataResource: ClientMetadataResourceFetch;
}

/** Small typed helpers over the database adapter Better Auth hands to hooks. */
type Adapter = {
  findOne<T>(args: { model: string; where: { field: string; value: string }[] }): Promise<T | null>;
  findMany<T>(args: { model: string; where: { field: string; value: string }[] }): Promise<T[]>;
  create<T>(args: { model: string; data: Record<string, unknown>; forceAllowId?: boolean }): Promise<T>;
};
type Member = { id: string; organizationId: string; userId: string; role: string };

async function findMembership(adapter: Adapter, userId: string, organizationId: string): Promise<Member | null> {
  return adapter.findOne<Member>({
    model: "member",
    where: [
      { field: "userId", value: userId },
      { field: "organizationId", value: organizationId },
    ],
  });
}

/** The user's first company, creating a personal one (with them as admin) if they have none. */
async function firstCompanyOf(adapter: Adapter, userId: string): Promise<string> {
  const first = await adapter.findOne<Member>({ model: "member", where: [{ field: "userId", value: userId }] });
  if (first) return first.organizationId;
  const user = await adapter.findOne<{ name: string; email: string }>({ model: "user", where: [{ field: "id", value: userId }] });
  const org = await adapter.create<{ id: string }>({
    model: "organization",
    data: {
      name: `${user?.name || user?.email || "My"}'s company`,
      slug: `personal-${userId}`.toLowerCase(),
      createdAt: new Date(),
    },
  });
  await adapter.create({
    model: "member",
    data: { organizationId: org.id, userId, role: "admin", createdAt: new Date() },
  });
  return org.id;
}

export function buildAuthOptions(settings: AuthSettings) {
  // The MCP endpoint is the "resource" every token is issued for (its audience).
  // A token minted for any other server is refused, even if we signed it.
  const resource = `${settings.origin}/mcp`;

  return {
    // The Worker serves Better Auth's endpoints under /api/auth (the default).
    baseURL: settings.origin,
    secret: settings.secret,
    database: settings.database,

    // People sign in with an email and a password. Kept simple for the bootcamp:
    // no email verification, because the Worker sends no email yet.
    emailAndPassword: { enabled: true, minPasswordLength: 10 },

    // Slow down password guessing: Better Auth limits requests per IP address
    // (stricter on sign-in and sign-up). Counts are kept in D1, not in memory,
    // because each Worker copy has its own memory and would count separately.
    rateLimit: { enabled: true, storage: "database" },

    // The JWT plugin's own /token route hands out session JWTs; MCP clients
    // must use the OAuth token endpoint instead, so we switch this one off.
    disabledPaths: ["/token"],

    databaseHooks: {
      session: {
        create: {
          // Every user belongs to a company, and every sign-in starts in one, so
          // the OAuth flow always has a company to put in the token.
          // A user's first sign-in (sign-up signs them in too) creates a
          // personal company with them as its admin. This runs at session
          // creation, not user creation, because Better Auth may run user hooks
          // after the first session already exists.
          before: async (session, ctx) => {
            if (!ctx) return;
            const adapter = ctx.context.adapter as unknown as Adapter;
            const orgId = await firstCompanyOf(adapter, session.userId);
            return { data: { ...session, activeOrganizationId: orgId } };
          },
        },
      },
    },

    plugins: [
      // Companies (tenants), their members and roles. The creator of a company is an admin.
      organization({ creatorRole: "admin" }),

      // Signs access tokens as JWTs and publishes the public keys at /api/auth/jwks.
      // disableSettingJwtHeader: don't add a session JWT header to every response.
      jwt({ disableSettingJwtHeader: true }),

      // mcp() IS the OAuth 2.1 authorization server (it is built on oauthProvider,
      // so we don't add that plugin as well). It also serves the discovery documents.
      mcp({
        resource,
        loginPage: "/login",
        consentPage: "/consent",
        // Dynamic Client Registration: deprecated in the 2026-07-28 spec, but still
        // allowed as a fallback for clients that don't support CIMD yet. It must be
        // open (no session) because the client registers before anyone signs in.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,

        // After sign-in and before consent: which company is this connection for?
        postLogin: {
          page: "/select-company",
          // Ask only when the user belongs to more than one company.
          shouldRedirect: async ({ user, session, isContinuation }) => {
            const adapter = (await ctxAdapter()) as Adapter;
            const activeOrg = session.activeOrganizationId as string | null | undefined;
            if (isContinuation) {
              // The client sends this request, so check the choice is real.
              return !(activeOrg && (await findMembership(adapter, user.id, activeOrg)));
            }
            const memberships = await adapter.findMany<Member>({ model: "member", where: [{ field: "userId", value: user.id }] });
            return memberships.length > 1 || !activeOrg;
          },
          // The chosen company becomes the consent's reference ID, which
          // customAccessTokenClaims below writes into every token.
          consentReferenceId: async ({ user, session }) => {
            const adapter = (await ctxAdapter()) as Adapter;
            const activeOrg = session.activeOrganizationId as string | null | undefined;
            if (!activeOrg || !(await findMembership(adapter, user.id, activeOrg))) {
              throw new Error("Choose a company you belong to before connecting.");
            }
            return activeOrg;
          },
        },

        // Put the company in the token. The role is NOT put here: it is looked up
        // on every request, so a demotion takes effect on the very next call.
        customAccessTokenClaims: async ({ user, referenceId }) => {
          if (!user) return {};
          const adapter = (await ctxAdapter()) as Adapter;
          if (!referenceId || !(await findMembership(adapter, user.id, referenceId))) {
            // Refuse to issue a token for a company the user no longer belongs to.
            throw new Error("The user is not a member of this company.");
          }
          return { [ORG_CLAIM]: referenceId };
        },
      }),

      // Client ID Metadata Documents: the app's client_id is a URL to a JSON file
      // describing it (ChatGPT uses https://chatgpt.com/oauth/client.json).
      // This is the way the 2026-07-28 spec prefers.
      cimd({
        fetchClientMetadataResource: settings.fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  } satisfies BetterAuthOptions;

  // postLogin and customAccessTokenClaims receive no database handle, so they
  // read it from the running auth instance (set by setAuthContext in src/auth.ts).
  async function ctxAdapter(): Promise<unknown> {
    if (!adapterSource) throw new Error("Auth context is not ready.");
    return (await adapterSource()).adapter;
  }
}

let adapterSource: (() => Promise<{ adapter: unknown }>) | undefined;

/** Lets the hooks above reach the auth instance's database adapter. */
export function setAuthContext(source: () => Promise<{ adapter: unknown }>): void {
  adapterSource = source;
}
