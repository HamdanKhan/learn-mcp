import { describe, expect, it } from "vitest";
import { withDb } from "../src/db";

/** Runs statements in a transaction that is always undone, so tests can't affect each other. */
const attempt = (sql: string) =>
  withDb(async (db) => {
    await db.query("BEGIN");
    try {
      return await db.query(sql);
    } finally {
      await db.query("ROLLBACK");
    }
  });

describe("the normalized design", () => {
  it("keeps every sale and the exact total from the spreadsheet", async () => {
    const { rows } = await withDb((db) =>
      db.query(`SELECT
        (SELECT count(DISTINCT order_no)::int FROM staging.flat_sales WHERE org_id = 'org-demo') AS sheet_orders,
        (SELECT count(*)::int FROM orders WHERE org_id = 'org-demo') AS orders,
        (SELECT sum(p::numeric * q::int) FROM staging.flat_sales, unnest(string_to_array(unit_price, '; '), string_to_array(quantity, '; ')) AS x(p, q) WHERE org_id = 'org-demo') AS sheet_total,
        (SELECT sum(unit_price * quantity) FROM order_items WHERE org_id = 'org-demo') AS total`),
    );
    expect(rows[0].orders).toBe(rows[0].sheet_orders);
    expect(Number(rows[0].total)).toBe(Number(rows[0].sheet_total)); // 3249930.00 and 3249930 are equal
  });

  it("gives Bismillah Traders one city, the one they moved to", async () => {
    const { rows } = await withDb((db) => db.query("SELECT city FROM customers WHERE org_id = 'org-demo' AND name = 'Bismillah Traders'"));
    expect(rows).toEqual([{ city: "Lahore" }]);
  });

  it("fixes the insert and delete anomalies: a customer exists without an order", async () => {
    await attempt("INSERT INTO customers (org_id, name, email, city) VALUES ('org-demo', 'Gwadar Seafoods', 'hello@gwadar.example', 'Gwadar')");
    const { rows } = await withDb(async (db) => {
      await db.query("BEGIN");
      await db.query("DELETE FROM order_items WHERE org_id = 'org-demo' AND order_id = 1077");
      await db.query("DELETE FROM orders WHERE org_id = 'org-demo' AND order_id = 1077");
      const left = await db.query("SELECT city FROM customers WHERE org_id = 'org-demo' AND name = 'Quetta Dry Fruits'");
      await db.query("ROLLBACK");
      return left;
    });
    expect(rows).toEqual([{ city: "Quetta" }]);
  });

  it("refuses an order that points at another company's customer", async () => {
    // org-empty has no customers, so customer 1 exists only in other companies.
    await expect(attempt("INSERT INTO orders (org_id, order_id, customer_id, order_date) VALUES ('org-empty', 1, 1, '2026-12-01')")).rejects.toThrow(
      "foreign key",
    );
  });

  it("refuses bad data: zero quantity, negative price, duplicate email", async () => {
    await expect(attempt("UPDATE order_items SET quantity = 0 WHERE org_id = 'org-demo'")).rejects.toThrow("check constraint");
    await expect(attempt("UPDATE products SET list_price = -1 WHERE org_id = 'org-demo'")).rejects.toThrow("check constraint");
    await expect(
      attempt("INSERT INTO customers (org_id, name, email, city) SELECT org_id, name, email, city FROM customers WHERE org_id = 'org-demo' LIMIT 1"),
    ).rejects.toThrow("unique constraint");
  });
});
