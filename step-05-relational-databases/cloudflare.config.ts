import { bindings, defineConfig } from "cf/config";

// The Worker's name becomes part of its public URL:
// https://learn-mcp-step-05.<your-subdomain>.workers.dev
// A function config: `mode` is "development" under `cf dev` and "production" for builds and deploys.
export default defineConfig(({ mode }) => ({
	worker: {
		name: "learn-mcp-step-05",
		// Today's date in UTC. Node.js compatibility (which pg needs) is on by default from 2026-08-04, so no flag is set.
		compatibilityDate: "2026-12-27",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			// Step 05's own sign-in database (learn-mcp-step-05-auth). D1 holds auth data only:
			// users, sessions, companies and OAuth clients. Business data never goes here.
			AUTH_DB: bindings.d1({
				id: "1977c274-200e-41eb-b115-8de1c0aface5",
			}),
			// The Worker's public origin. Better Auth uses it as the issuer, and the
			// MCP resource (the token audience) is this plus /mcp. Under `cf dev` it is the local server.
			BETTER_AUTH_URL: bindings.text(
				mode === "development" ? "http://localhost:5173" : "https://learn-mcp-step-05.talktohamdan.workers.dev",
			),
			// Signs cookies and OAuth state. Set with `cf workers secrets update BETTER_AUTH_SECRET`
			// (deployed) and in .dev.vars (local). Never committed.
			BETTER_AUTH_SECRET: bindings.secret(),
			// Neon connection string (business data). It contains a password, so it is a secret too:
			// `cf workers secrets update DATABASE_URL` (deployed) and .dev.vars (local).
			DATABASE_URL: bindings.secret(),
		},
	},
}));
