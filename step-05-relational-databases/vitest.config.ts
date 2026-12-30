import { createServer } from "node:net";
import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

/** Asks the computer for a free port, for the test run's own Postgres. */
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer().on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

// Runs the tests inside the real Workers runtime (workerd), using cloudflare.config.ts.
// The auth database starts empty in every test run, so we read the D1 migrations
// here (in Node) and apply them in test/setup.ts (inside the Worker).
export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  const databaseUrl = `postgresql://postgres@127.0.0.1:${await freePort()}/postgres`;
  return {
    plugins: [
      cloudflareTest({
        config: true,
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Test-only values, so tests never need a real .dev.vars.
            BETTER_AUTH_SECRET: "test-only-secret-that-is-at-least-32-chars",
            DATABASE_URL: databaseUrl,
            BETTER_AUTH_URL: "http://localhost:5173",
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/setup.ts"],
      // Starts and stops the real Postgres that the business-data tests use.
      globalSetup: ["./test/postgres.ts"],
      env: { TEST_DATABASE_URL: databaseUrl },
    },
  };
});
