import { describe, expect, it } from "vitest";
import type { Identity } from "../src/identity";
import { withDb } from "../src/db";
import { QUESTION_NAMES } from "../src/questions";
import { alice, callTool, rpc } from "./mcp-client";

// alice is in org-acme, which test/postgres.ts filled with the sample sales.
const ask = (question: string, more: Record<string, unknown> = {}, as: Identity = alice) => callTool("answer_business_question", { question, ...more }, as);
const nobody: Identity = { userId: "user-new", orgId: "org-empty", role: "admin" };

describe("the read-only sales tools", () => {
  it("are listed as read-only, and none accepts SQL or a company", async () => {
    const { tools } = await rpc("tools/list");
    expect(tools.map((t: any) => t.name).sort()).toEqual(["answer_business_question", "compare_designs", "describe_schema", "list_company_members"]);
    for (const tool of tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(Object.keys(tool.inputSchema.properties ?? {}).filter((k) => /sql|query|org|company|user/i.test(k))).toEqual([]);
    }
  });

  it.each(QUESTION_NAMES)("answers %s", async (question) => {
    // Everyone has ordered at some time, so this question needs a period to find someone quiet.
    const period = question === "customers_without_orders" ? { from: "2026-12-01", to: "2026-12-31" } : {};
    const result = await ask(question, period);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows.length).toBeGreaterThan(0);
  });

  it("gets totals that agree with the spreadsheet's known total", async () => {
    const sum = async (q: string) => (await ask(q, { limit: 50 })).structuredContent.rows.reduce((n: number, r: any) => n + r.revenue, 0);
    for (const q of ["monthly_revenue", "top_products", "best_customers", "revenue_by_category", "revenue_by_city"]) {
      expect(await sum(q)).toBeCloseTo(3249930, 2);
    }
  });

  it("limits the period, includes both end days, and says when there is more", async () => {
    const november = await ask("monthly_revenue", { from: "2026-11-01", to: "2026-11-30" });
    expect(november.structuredContent.rows.map((r: any) => r.month)).toEqual(["2026-11"]);
    const oneDay = await ask("largest_orders", { from: "2026-01-04", to: "2026-01-04" });
    expect(oneDay.structuredContent.rows.map((r: any) => r.order_id)).toEqual([1002]);
    expect((await ask("top_products", { limit: 3 })).structuredContent).toMatchObject({ more: true, rows: { length: 3 } });
  });

  it("keeps the price paid: January's rice stays at 1850 although today's price is 2000", async () => {
    const { rows } = (await ask("price_changes")).structuredContent;
    expect(rows.find((r: any) => r.product === "Basmati Rice 5kg")).toMatchObject({ lowest_paid: 1850, highest_paid: 2000, list_price_today: 2000 });
  });

  it("refuses SQL, unknown questions, bad dates and swapped dates", async () => {
    expect((await ask("SELECT * FROM customers")).isError).toBe(true);
    expect((await ask("top_products", { from: "2026-01-01'; DROP TABLE orders; --" })).isError).toBe(true);
    expect((await ask("top_products", { from: "2026-12-01", to: "2026-01-01" })).content[0].text).toContain("Swap");
  });
});

describe("describe_schema and compare_designs", () => {
  it("describes the six tables with their keys", async () => {
    const { tables } = (await callTool("describe_schema", {})).structuredContent;
    expect(tables.map((t: any) => t.table)).toEqual(["customers", "categories", "products", "orders", "order_items", "staging.flat_sales"]);
    const orders = tables.find((t: any) => t.table === "orders");
    expect(orders.rows).toBe(160);
    expect(orders.keys).toContain("PRIMARY KEY (org_id, order_id)");
    expect(orders.keys.join()).toContain("FOREIGN KEY (org_id, customer_id) REFERENCES customers");
  });

  it("shows the customer with two cities, and only that one", async () => {
    const { differences, anomalies } = (await callTool("compare_designs", { question: "customer_cities" })).structuredContent;
    expect(differences).toEqual([{ item: "Bismillah Traders", spreadsheet: "Lahore and Multan", normalized: "Lahore" }]);
    expect(anomalies.find((a: any) => a.kind === "delete anomaly").examples).toEqual(["Quetta Dry Fruits"]);
  });

  it("shows the spreadsheet's revenue is too low, never too high", async () => {
    const { differences } = (await callTool("compare_designs", { question: "revenue_by_product" })).structuredContent;
    expect(differences.length).toBeGreaterThan(0);
    for (const d of differences) expect(d.spreadsheet).toBeLessThan(d.normalized);
  });
});

describe("each company sees only its own sales", () => {
  it("shows a new company nothing", async () => {
    expect((await ask("best_customers", {}, nobody)).structuredContent.rows).toEqual([]);
    const { tables } = (await callTool("describe_schema", {}, nobody)).structuredContent;
    expect(tables.every((t: any) => t.rows === 0)).toBe(true);
    expect((await callTool("compare_designs", { question: "customer_cities" }, nobody)).isError).toBe(true);
  });

  it("never shows one company's customer to another", async () => {
    await withDb((db) => db.query("INSERT INTO customers (org_id, name, email, city) VALUES ('org-other', 'Secret Client', 's@secret.example', 'Murree')"));
    const mine = await ask("customers_without_orders", { from: "2026-12-01", limit: 50 });
    expect(JSON.stringify(mine)).not.toContain("Secret Client");
    const theirs = await ask("customers_without_orders", { from: "2026-12-01", limit: 50 }, { ...alice, orgId: "org-other" });
    expect(JSON.stringify(theirs)).toContain("Secret Client");
  });
});
