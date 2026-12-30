import { env } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { buildAuthOptions, setAuthContext } from "./auth-options";
import { fetchClientMetadataResource } from "./cimd-fetch";

// One Better Auth instance per Worker copy, created at start-up. It holds
// configuration only: every user, session and client lives in D1, never in memory.
export const auth = betterAuth(
  buildAuthOptions({
    database: env.AUTH_DB,
    secret: env.BETTER_AUTH_SECRET,
    // BETTER_AUTH_URL is the Worker's public origin. Strip any trailing slash.
    origin: env.BETTER_AUTH_URL.replace(/\/$/, ""),
    fetchClientMetadataResource,
  }),
);

setAuthContext(() => auth.$context);
