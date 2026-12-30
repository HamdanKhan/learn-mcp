import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestProject } from "vitest/node";
import { migrate } from "../scripts/migrate";
import { seedCompany } from "../scripts/seed-company";

// Starts a real, empty Postgres for this test run and deletes it afterwards.
// A mock would accept a wrong SQL statement; a real server doesn't.
// Needs Postgres installed (initdb and pg_ctl on the PATH). It never touches Neon.
export default async function setup(project: TestProject) {
  const url = new URL(project.config.env.TEST_DATABASE_URL!);
  const dir = mkdtempSync(join(tmpdir(), "learn-mcp-pg-"));
  const data = join(dir, "data");
  execFileSync("initdb", ["-D", data, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=C"], { stdio: "ignore" });
  // Listens on this computer only, on the port vitest.config.ts chose.
  const options = `-p ${url.port} -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c fsync=off`;
  execFileSync("pg_ctl", ["-D", data, "-o", options, "-l", join(dir, "log"), "-w", "start"], {
    stdio: "ignore",
    // On a Mac, Postgres refuses to start when no language setting (locale) is set.
    env: { ...process.env, LC_ALL: "en_US.UTF-8" },
  });
  const stop = () => {
    execFileSync("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    // The same runner and files Neon gets, so every test run also tests the migrations.
    await migrate(url.href, "./db/migrations", () => {});
    // Two companies with the same sample data, so tests can check they never mix.
    await seedCompany(url.href, "org-acme");
    await seedCompany(url.href, "org-other");
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
