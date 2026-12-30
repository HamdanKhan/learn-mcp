import type { Client } from "pg";

// What each table is for. Postgres knows the columns and keys; it doesn't know the reasons.
// This list also decides which tables describe_schema may show.
const PURPOSE: Record<string, string> = {
  "public.customers": "One row per customer. The city lives here, once.",
  "public.categories": "One row per product category.",
  "public.products": "One row per product, with today's list price.",
  "public.orders": "One row per order: who bought and when.",
  "public.order_items":
    "One row per product in an order. unit_price is the price paid on the day of the sale, a copy kept on purpose so old sales don't change when the list price does.",
  "staging.flat_sales": "The original messy spreadsheet, kept only to compare designs. Not used for business answers.",
};

export interface TableInfo {
  table: string;
  purpose: string;
  rows: number;
  columns: { name: string; type: string; required: boolean }[];
  keys: string[];
}

export async function describeTables(db: Client, orgId: string): Promise<TableInfo[]> {
  const names = Object.keys(PURPOSE);
  const columns = await db.query<{ table: string; name: string; type: string; required: boolean }>(
    `SELECT table_schema || '.' || table_name AS table, column_name AS name, data_type AS type, is_nullable = 'NO' AS required
     FROM information_schema.columns WHERE table_schema || '.' || table_name = ANY($1) ORDER BY ordinal_position`,
    [names],
  );
  // p = primary key, f = foreign key, u = unique, c = check
  const keys = await db.query<{ table: string; definition: string }>(
    `SELECT n.nspname || '.' || t.relname AS table, pg_get_constraintdef(k.oid) AS definition
     FROM pg_constraint k JOIN pg_class t ON t.oid = k.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname || '.' || t.relname = ANY($1) AND k.contype IN ('p', 'f', 'u', 'c')
     ORDER BY position(k.contype::text IN 'pfuc'), definition`,
    [names],
  );
  // Counts only this company's rows.
  const counts = await db.query<{ table: string; rows: number }>(
    `SELECT 'public.customers' AS table, count(*)::int AS rows FROM customers WHERE org_id = $1
     UNION ALL SELECT 'public.categories', count(*)::int FROM categories WHERE org_id = $1
     UNION ALL SELECT 'public.products', count(*)::int FROM products WHERE org_id = $1
     UNION ALL SELECT 'public.orders', count(*)::int FROM orders WHERE org_id = $1
     UNION ALL SELECT 'public.order_items', count(*)::int FROM order_items WHERE org_id = $1
     UNION ALL SELECT 'staging.flat_sales', count(*)::int FROM staging.flat_sales WHERE org_id = $1`,
    [orgId],
  );
  return names.map((table) => ({
    table: table.replace("public.", ""),
    purpose: PURPOSE[table]!,
    rows: counts.rows.find((r) => r.table === table)?.rows ?? 0,
    columns: columns.rows.filter((r) => r.table === table).map(({ name, type, required }) => ({ name, type, required })),
    keys: keys.rows.filter((r) => r.table === table).map((r) => r.definition),
  }));
}
