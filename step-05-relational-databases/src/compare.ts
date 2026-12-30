import type { Client } from "pg";

// Runs one question against the messy spreadsheet and the normalized tables, to show
// why the design matters. $1 is always the signed-in user's company.

export const COMPARISONS = ["customer_cities", "revenue_by_city", "revenue_by_product"] as const;
export type Comparison = (typeof COMPARISONS)[number];

// A cell such as '1850; 620' isn't a number, so the simple query on the sheet has to
// skip those rows, and its totals come out too low. That is the 1NF problem, live.
const ONE_NUMBER = "unit_price ~ '^[0-9.]+$' AND quantity ~ '^[0-9]+$'";

const SQL: Record<Comparison, { meaning: string; flat: string; normalized: string }> = {
  customer_cities: {
    meaning: "Which city is each customer in?",
    flat: `SELECT customer_name AS item, string_agg(DISTINCT customer_city, ' and ' ORDER BY customer_city) AS value
      FROM staging.flat_sales WHERE org_id = $1 GROUP BY customer_name`,
    normalized: "SELECT name AS item, city AS value FROM customers WHERE org_id = $1",
  },
  revenue_by_city: {
    meaning: "How much revenue comes from each city?",
    flat: `SELECT customer_city AS item, sum(unit_price::numeric * quantity::int)::float8 AS value
      FROM staging.flat_sales WHERE org_id = $1 AND ${ONE_NUMBER} GROUP BY customer_city`,
    normalized: `SELECT c.city AS item, sum(i.quantity * i.unit_price)::float8 AS value
      FROM orders o JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
      JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
      WHERE o.org_id = $1 GROUP BY c.city`,
  },
  revenue_by_product: {
    meaning: "How much revenue comes from each product?",
    flat: `SELECT product_name AS item, sum(unit_price::numeric * quantity::int)::float8 AS value
      FROM staging.flat_sales WHERE org_id = $1 AND ${ONE_NUMBER} GROUP BY product_name`,
    normalized: `SELECT p.name AS item, sum(i.quantity * i.unit_price)::float8 AS value
      FROM order_items i JOIN products p ON p.org_id = i.org_id AND p.product_id = i.product_id
      WHERE i.org_id = $1 GROUP BY p.name`,
  },
};

type Value = string | number | null;
type Pair = { item: string; value: Value };

export interface ComparisonResult {
  question: Comparison;
  meaning: string;
  itemsCompared: number;
  differences: { item: string; spreadsheet: Value; normalized: Value }[];
  anomalies: { kind: string; explanation: string; examples: string[] }[];
}

export async function compareDesigns(db: Client, orgId: string, question: Comparison): Promise<ComparisonResult> {
  const { meaning, flat, normalized } = SQL[question];
  const sheet = new Map((await db.query<Pair>(flat, [orgId])).rows.map((r) => [r.item, r.value]));
  const tables = new Map((await db.query<Pair>(normalized, [orgId])).rows.map((r) => [r.item, r.value]));
  const items = [...new Set([...sheet.keys(), ...tables.keys()])].sort();
  const differences = items
    .map((item) => ({ item, spreadsheet: sheet.get(item) ?? null, normalized: tables.get(item) ?? null }))
    .filter((d) => d.spreadsheet !== d.normalized);

  const examples = async (sql: string) => (await db.query<{ example: string }>(sql, [orgId])).rows.map((r) => r.example);
  const anomalies = [
    {
      kind: "update anomaly",
      explanation:
        "The sheet repeats a customer's city on every row. When a customer moved, only some rows were changed, so the sheet now gives two cities. The customers table stores the city once.",
      examples: await examples(
        `SELECT customer_name || ': ' || string_agg(customer_city || ' on ' || n || ' rows', ', ' ORDER BY customer_city) AS example
         FROM (SELECT customer_name, customer_city, count(*) AS n FROM staging.flat_sales WHERE org_id = $1 GROUP BY 1, 2) AS cities
         GROUP BY customer_name HAVING count(*) > 1 ORDER BY 1 LIMIT 5`,
      ),
    },
    {
      kind: "delete anomaly",
      explanation: "These customers appear in only one order. Deleting that order from the sheet would erase the customer too. The customers table keeps them.",
      examples: await examples(
        `SELECT customer_name AS example FROM staging.flat_sales WHERE org_id = $1
         GROUP BY customer_name HAVING count(DISTINCT order_no) = 1 ORDER BY 1 LIMIT 5`,
      ),
    },
    {
      kind: "insert anomaly",
      explanation: "The sheet can't hold a new customer until they order something, because every row needs an order and a product. The customers table can.",
      examples: [],
    },
    {
      kind: "several values in one cell (breaks 1NF)",
      explanation: "These orders squeeze several products into one cell. A simple total skips them, so the sheet's revenue comes out too low.",
      examples: await examples(
        `SELECT 'order ' || order_no || ': ' || product_name AS example FROM staging.flat_sales
         WHERE org_id = $1 AND product_name LIKE '%;%' ORDER BY order_no LIMIT 5`,
      ),
    },
  ];
  return { question, meaning, itemsCompared: items.length, differences, anomalies };
}
