// Used ONLY by Better Auth's CLI to generate the D1 schema:
//   npx auth generate --config auth.cli.ts --adapter kysely --dialect sqlite --output <file>  (then copy only the new tables into the next migrations/NNNN_*.sql)
// The CLI runs in Node, where Cloudflare bindings don't exist, so this file
// builds the same options as the Worker (src/auth-options.ts) with stand-ins.
// The plugins, and so the tables, are exactly the Worker's.
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { buildAuthOptions } from "./src/auth-options";

export const auth = betterAuth(
  buildAuthOptions({
    database: new DatabaseSync(":memory:"),
    secret: "schema-generation-only-not-a-real-secret-000",
    origin: "http://localhost:5173",
    fetchClientMetadataResource: () => {
      throw new Error("Not used during schema generation.");
    },
  }),
);
