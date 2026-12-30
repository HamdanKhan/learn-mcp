import { Client } from "pg";

// Copies the demo company's sample sales into another company, so its members see data.
// Run it on your computer: npm run db:seed -- <company id>
// The company ID is the organization ID from the sign-in database (D1).

const DEMO = "org-demo";

export async function seedCompany(connectionString: string, orgId: string): Promise<boolean> {
  if (!orgId || orgId === DEMO) throw new Error("Give the ID of your own company, for example: npm run db:seed -- abc123");
  const db = new Client({ connectionString });
  db.on("error", (error) => console.error("Postgres connection error:", error.message));
  await db.connect();
  try {
    // All or nothing, so a failure can't leave half a company behind.
    await db.query("BEGIN");
    const existing = await db.query("SELECT 1 FROM customers WHERE org_id = $1 LIMIT 1", [orgId]);
    if (existing.rowCount) {
      await db.query("ROLLBACK");
      return false; // already seeded: running it twice changes nothing
    }
    // Parents before children. The IDs can stay the same, because every key also includes the company.
    const copies = [
      "INSERT INTO customers (org_id, customer_id, name, email, city) SELECT $1, customer_id, name, email, city FROM customers WHERE org_id = $2",
      "INSERT INTO categories (org_id, category_id, name) SELECT $1, category_id, name FROM categories WHERE org_id = $2",
      "INSERT INTO products (org_id, product_id, category_id, name, list_price) SELECT $1, product_id, category_id, name, list_price FROM products WHERE org_id = $2",
      "INSERT INTO orders (org_id, order_id, customer_id, order_date) SELECT $1, order_id, customer_id, order_date FROM orders WHERE org_id = $2",
      "INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price) SELECT $1, order_id, product_id, quantity, unit_price FROM order_items WHERE org_id = $2",
      `INSERT INTO staging.flat_sales (org_id, line_no, order_no, order_date, customer_name, customer_email, customer_city, product_name, category, unit_price, quantity)
       SELECT $1, line_no, order_no, order_date, customer_name, customer_email, customer_city, product_name, category, unit_price, quantity FROM staging.flat_sales WHERE org_id = $2`,
    ];
    for (const sql of copies) await db.query(sql, [orgId, DEMO]);
    await db.query("COMMIT");
    return true;
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await db.end();
  }
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is empty.");
    process.exit(1);
  }
  console.log(`Database: ${new URL(url).hostname}`);
  try {
    console.log((await seedCompany(url, process.argv[2] ?? "")) ? "Sample sales copied into your company." : "This company already has data. Nothing changed.");
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
