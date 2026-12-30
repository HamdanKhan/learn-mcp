import type { Client } from "pg";

// The ten business questions the model may ask. Each is SQL we wrote and reviewed.
// The model only picks a name and fills in dates and a limit; those travel separately
// from the SQL as parameters ($1 to $4), so they can never become part of the command.
//
// Every query gets the same four parameters:
//   $1 the signed-in user's company   $2 from date or NULL   $3 to date or NULL   $4 how many rows

export const QUESTION_NAMES = [
  "monthly_revenue",
  "top_products",
  "best_customers",
  "revenue_by_category",
  "revenue_by_city",
  "average_order_value",
  "largest_orders",
  "repeat_customers",
  "customers_without_orders",
  "price_changes",
] as const;
export type QuestionName = (typeof QUESTION_NAMES)[number];

/** Every order line in the period, with its order. Used at the start of most questions. */
const LINES = `
  FROM orders o
  JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id`;
const PERIOD = `
  WHERE o.org_id = $1
    AND ($2::date IS NULL OR o.order_date >= $2::date)
    AND ($3::date IS NULL OR o.order_date <= $3::date)`;
const REVENUE = "sum(i.quantity * i.unit_price)::float8 AS revenue";

export const QUESTIONS: Record<QuestionName, { meaning: string; sql: string }> = {
  monthly_revenue: {
    meaning: "Revenue and number of orders for each month, oldest first",
    sql: `SELECT to_char(o.order_date, 'YYYY-MM') AS month, ${REVENUE}, count(DISTINCT o.order_id)::int AS orders
      ${LINES} ${PERIOD} GROUP BY month ORDER BY month LIMIT $4`,
  },
  top_products: {
    meaning: "Products with the most revenue, with units sold",
    sql: `SELECT p.name AS product, ${REVENUE}, sum(i.quantity)::int AS units_sold
      ${LINES} JOIN products p ON p.org_id = i.org_id AND p.product_id = i.product_id
      ${PERIOD} GROUP BY p.product_id, p.name ORDER BY revenue DESC, product LIMIT $4`,
  },
  best_customers: {
    meaning: "Customers who bought the most, by revenue",
    sql: `SELECT c.name AS customer, c.city, ${REVENUE}, count(DISTINCT o.order_id)::int AS orders
      ${LINES} JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
      ${PERIOD} GROUP BY c.customer_id, c.name, c.city ORDER BY revenue DESC, customer LIMIT $4`,
  },
  revenue_by_category: {
    meaning: "Revenue for each product category",
    sql: `SELECT g.name AS category, ${REVENUE}, sum(i.quantity)::int AS units_sold
      ${LINES} JOIN products p ON p.org_id = i.org_id AND p.product_id = i.product_id
      JOIN categories g ON g.org_id = p.org_id AND g.category_id = p.category_id
      ${PERIOD} GROUP BY g.category_id, g.name ORDER BY revenue DESC, category LIMIT $4`,
  },
  revenue_by_city: {
    meaning: "Revenue for each customer city (the customer's current city)",
    sql: `SELECT c.city, ${REVENUE}, count(DISTINCT c.customer_id)::int AS customers
      ${LINES} JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
      ${PERIOD} GROUP BY c.city ORDER BY revenue DESC, city LIMIT $4`,
  },
  average_order_value: {
    meaning: "The number of orders and the average, smallest and largest order value",
    sql: `SELECT count(*)::int AS orders, round(avg(value), 2)::float8 AS average_value,
        min(value)::float8 AS smallest, max(value)::float8 AS largest
      FROM (SELECT sum(i.quantity * i.unit_price) AS value ${LINES} ${PERIOD} GROUP BY o.order_id) AS per_order
      HAVING count(*) > 0 LIMIT $4`,
  },
  largest_orders: {
    meaning: "The single orders with the highest value",
    sql: `SELECT o.order_id, o.order_date::text AS order_date, c.name AS customer, ${REVENUE}, count(*)::int AS products
      ${LINES} JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
      ${PERIOD} GROUP BY o.order_id, o.order_date, c.name ORDER BY revenue DESC, o.order_id LIMIT $4`,
  },
  repeat_customers: {
    meaning: "Customers with two or more orders, most orders first",
    sql: `SELECT c.name AS customer, count(*)::int AS orders, min(o.order_date)::text AS first_order, max(o.order_date)::text AS last_order
      FROM orders o JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
      ${PERIOD} GROUP BY c.customer_id, c.name HAVING count(*) >= 2 ORDER BY orders DESC, customer LIMIT $4`,
  },
  customers_without_orders: {
    meaning: "Customers who placed no order in the period, with the date of their last order ever (use a period to find quiet customers)",
    sql: `SELECT c.name AS customer, c.city, c.email,
        (SELECT max(e.order_date)::text FROM orders e WHERE e.org_id = c.org_id AND e.customer_id = c.customer_id) AS last_order
      FROM customers c
      WHERE c.org_id = $1 AND NOT EXISTS (SELECT 1 FROM orders o ${PERIOD} AND o.customer_id = c.customer_id)
      ORDER BY last_order NULLS FIRST, customer LIMIT $4`,
  },
  price_changes: {
    meaning: "Products sold at more than one price in the period, with the lowest and highest price paid and today's list price",
    sql: `SELECT p.name AS product, min(i.unit_price)::float8 AS lowest_paid, max(i.unit_price)::float8 AS highest_paid, p.list_price::float8 AS list_price_today
      ${LINES} JOIN products p ON p.org_id = i.org_id AND p.product_id = i.product_id
      ${PERIOD} GROUP BY p.product_id, p.name, p.list_price HAVING min(i.unit_price) <> max(i.unit_price)
      ORDER BY product LIMIT $4`,
  },
};

export type Row = Record<string, string | number | null>;

export async function askQuestion(
  db: Client,
  orgId: string,
  name: QuestionName,
  options: { from?: string; to?: string; limit: number },
): Promise<{ rows: Row[]; more: boolean }> {
  // Ask for one row more than needed: if it arrives, there is more to see.
  const { rows } = await db.query<Row>(QUESTIONS[name].sql, [orgId, options.from ?? null, options.to ?? null, options.limit + 1]);
  return { rows: rows.slice(0, options.limit), more: rows.length > options.limit };
}
