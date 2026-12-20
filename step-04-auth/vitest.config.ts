import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

// Runs the tests inside the real Workers runtime (workerd), using cloudflare.config.ts.
// The auth database starts empty in every test run, so we read the D1 migrations
// here (in Node) and apply them in test/setup.ts (inside the Worker).
export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        config: true,
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Test-only values, so tests never need a real .dev.vars.
            BETTER_AUTH_SECRET: "test-only-secret-that-is-at-least-32-chars",
            BETTER_AUTH_URL: "http://localhost:5173",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/setup.ts"] },
  };
});
