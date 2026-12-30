import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// TEST_MIGRATIONS is added by vitest.config.ts; it exists only in tests.
const testEnv = env as unknown as Env & { TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] };

// Create the Better Auth tables in the test's local D1 before any test runs.
await applyD1Migrations(testEnv.AUTH_DB, testEnv.TEST_MIGRATIONS);
