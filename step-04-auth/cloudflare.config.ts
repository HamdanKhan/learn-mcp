import { bindings, defineConfig } from "cf/config";

// The Worker's name becomes part of its public URL:
// https://learn-mcp-step-04.<your-subdomain>.workers.dev
export default defineConfig({
	worker: {
		name: "learn-mcp-step-04",
		// Today's date in UTC. No nodejs_compat flag: Node.js compatibility is on by default from 2026-08-04.
		compatibilityDate: "2026-12-20",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			// Step 04's own KV namespace (learn-mcp-step-04-notes), so step 03's notes stay untouched.
			NOTES: bindings.kv({
				id: "3ed9e81e89b34839944a911feca592f0",
			}),
			// Step 04's sign-in database (learn-mcp-step-04-auth). D1 holds auth data only:
			// users, sessions, companies and OAuth clients. Business data never goes here.
			AUTH_DB: bindings.d1({
				id: "3f29ce09-8164-4dc0-b68f-faa2bcc72aa4",
			}),
		},
	},
});
