import { env } from "cloudflare:workers";
import { Client } from "pg";

/**
 * Opens one connection to Neon (the business database), runs `work`, and always closes it.
 *
 * Each call gets its own Client: a Worker must not share a connection between
 * requests. Step 6 puts Hyperdrive in front, which keeps a pool of ready
 * connections, so this function is the only place that will change.
 */
export async function withDb<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
  // If Neon drops the connection, pg emits an "error" event. With nobody listening
  // it would crash the request, so log it. The query that was running still fails normally.
  // Log only the message: the full object could include connection details.
  db.on("error", (error) => console.error("Postgres connection error:", error.message));
  try {
    await db.connect();
    return await work(db);
  } finally {
    // Closing must never hide the real result or the real error.
    await db.end().catch(() => {});
  }
}

/**
 * The same, for the read-only tools: Postgres itself refuses any change inside a
 * READ ONLY transaction, so even a mistake in our own SQL can't alter the data.
 */
export function readDb<T>(work: (db: Client) => Promise<T>): Promise<T> {
  return withDb(async (db) => {
    await db.query("BEGIN TRANSACTION READ ONLY");
    await db.query("SET LOCAL statement_timeout = '10s'"); // no query may run forever
    const result = await work(db);
    await db.query("COMMIT");
    return result; // on an error, withDb closes the connection, which undoes the transaction
  });
}
