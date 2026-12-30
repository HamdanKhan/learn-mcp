import { describe, expect, it } from "vitest";
import { withDb } from "../src/db";

describe("the business database connection", () => {
  it("runs a query with a parameter, from inside the Workers runtime", async () => {
    const rows = await withDb(async (db) => (await db.query("SELECT $1::int + 1 AS answer", [41])).rows);
    expect(rows).toEqual([{ answer: 42 }]);
  });

  it("passes a wrong SQL statement's error on", async () => {
    await expect(withDb((db) => db.query("SELECT * FROM no_such_table"))).rejects.toThrow("no_such_table");
  });

  it("closes the connection after each use", async () => {
    let kept: { query(sql: string): Promise<unknown> } | undefined;
    await withDb(async (db) => {
      kept = db;
    });
    await expect(kept!.query("SELECT 1")).rejects.toThrow();
  });
});
