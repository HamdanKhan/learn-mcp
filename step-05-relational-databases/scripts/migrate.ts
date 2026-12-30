import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "pg";

// Applies the numbered SQL files in db/migrations/ in order, each one once.
// It runs on your computer (npm run db:migrate), never inside the Worker.
// The schema_migrations table remembers which files this database already has.

// Any fixed number works: it names the lock that stops two runs at the same time.
const LOCK_ID = 5_050_505;

export async function migrate(connectionString: string, dir: string, log: (line: string) => void = console.log): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(file)) throw new Error(`${file}: name migrations like 0001_flat_sales.sql`);
  }

  const db = new Client({ connectionString });
  db.on("error", (error) => console.error("Postgres connection error:", error.message));
  await db.connect();
  const applied: string[] = [];
  try {
    await db.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
    await db.query(`CREATE TABLE IF NOT EXISTS public.schema_migrations (
      name       text PRIMARY KEY,
      checksum   text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await db.query<{ name: string; checksum: string }>("SELECT name, checksum FROM public.schema_migrations");
    const done = new Map(rows.map((r) => [r.name, r.checksum]));

    for (const file of files) {
      const sql = await readFile(join(dir, file), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      if (done.has(file)) {
        // An applied file is history. Changing it would make databases differ, so refuse.
        if (done.get(file) !== checksum) throw new Error(`${file} changed after it was applied. Write a new migration instead.`);
        log(`already applied  ${file}`);
        continue;
      }
      // One transaction per file: it applies completely, or not at all.
      await db.query("BEGIN");
      try {
        await db.query(sql);
        await db.query("INSERT INTO public.schema_migrations (name, checksum) VALUES ($1, $2)", [file, checksum]);
        await db.query("COMMIT");
      } catch (error) {
        await db.query("ROLLBACK");
        throw new Error(`${file} failed and was rolled back: ${(error as Error).message}`);
      }
      applied.push(file);
      log(`applied          ${file}`);
    }
    return applied;
  } finally {
    await db.end(); // also releases the lock
  }
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is empty. Paste your Neon dev branch's connection string into .dev.vars.");
    process.exit(1);
  }
  // Show which database this will change, never the password.
  const { hostname, pathname } = new URL(url);
  console.log(`Database: ${hostname}${pathname}`);
  try {
    const applied = await migrate(url, join(import.meta.dirname, "../db/migrations"));
    console.log(applied.length ? `${applied.length} migration(s) applied.` : "Nothing to do.");
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
