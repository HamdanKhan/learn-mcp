import { bindings, defineConfig } from "cf/config";

// The Worker's name becomes part of its public URL:
// https://learn-mcp-step-03.<your-subdomain>.workers.dev
export default defineConfig({
	worker: {
		name: "learn-mcp-step-03",
		// Today's date in UTC. No nodejs_compat flag: Node.js compatibility is on by default from 2026-08-04.
		compatibilityDate: "2026-12-19",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			// Step 03's own KV namespace (learn-mcp-step-03-notes), so step 02's notes stay untouched.
			NOTES: bindings.kv({
				id: "81ccf18c2a6d4ef59fddcca4b086cc54",
			}),
		},
	},
});
