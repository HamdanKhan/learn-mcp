import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { McpServer, type McpRequestContext } from "@modelcontextprotocol/server";
import { z } from "zod";
import { compareDesigns, COMPARISONS } from "./compare";
import { readDb } from "./db";
import { identityFrom } from "./identity";
import { askQuestion, QUESTION_NAMES, QUESTIONS } from "./questions";
import { describeTables } from "./schema-info";

const Value = z.union([z.string(), z.number(), z.null()]);

/** A clear, recoverable error: says what went wrong and what the model can do next. */
function toolError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

/** Runs a database read. If it fails, logs the reason for us and gives the model a safe message. */
async function reading<T extends object>(work: () => Promise<T>): Promise<T | ReturnType<typeof toolError>> {
  try {
    return await work();
  } catch (error) {
    console.error("Database read failed:", (error as Error).message);
    return toolError("The sales database could not answer just now. Try again in a moment. If it keeps failing, tell the user the database is unavailable.");
  }
}

const NO_DATA = "This company has no sales data yet, so there is nothing to report. Tell the user their company's data hasn't been loaded.";

// The factory builds a brand-new MCP server for every request. Nothing from
// one request survives into the next: the sales live in Neon, sign-in data in D1.
//
// Every request is signed in. The caller's identity arrives in ctx.authInfo, put
// there by the /mcp route after it verified the token. Every query below is given
// identity.orgId, and no tool accepts a company as input, so nobody can ask for
// another company's sales. No tool accepts SQL either.
function createServer(ctx: McpRequestContext): McpServer {
  const identity = identityFrom(ctx.authInfo);
  const server = new McpServer({ name: "learn-mcp-step-05", version: "0.5.0" });

  server.registerTool(
    "answer_business_question",
    {
      title: "Answer a business question",
      description:
        "Answer a question about the company's own sales from its database. Use this for anything about revenue, products, customers, orders or prices. " +
        "Pick the closest question:\n" +
        QUESTION_NAMES.map((name) => `- ${name}: ${QUESTIONS[name].meaning}`).join("\n") +
        "\nFor a period such as last month, work out the dates and pass from and to. Money is in Pakistani rupees (PKR). " +
        "If none of these fits, say so instead of guessing.",
      inputSchema: z.object({
        question: z.enum(QUESTION_NAMES).describe("Which question to answer."),
        from: z.iso.date().optional().describe("First day to include, as YYYY-MM-DD. Leave out for all dates."),
        to: z.iso.date().optional().describe("Last day to include, as YYYY-MM-DD. Leave out for all dates."),
        limit: z.int().min(1).max(50).default(12).describe("The most rows to return, 1 to 50. Defaults to 12."),
      }),
      outputSchema: z.object({
        question: z.enum(QUESTION_NAMES),
        meaning: z.string(),
        from: z.string().nullable(),
        to: z.string().nullable(),
        currency: z.literal("PKR"),
        rows: z.array(z.record(z.string(), Value)),
        more: z.boolean().describe("True when more rows exist than the limit allowed."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ question, from, to, limit }) =>
      reading(async () => {
        if (from && to && from > to) return toolError(`from (${from}) is after to (${to}). Swap the two dates and try again.`);
        const { rows, more } = await readDb((db) => askQuestion(db, identity.orgId, question, { from, to, limit }));
        const period = from || to ? ` (${from ?? "the start"} to ${to ?? "today"})` : "";
        const lines = rows.map((row) => "- " + Object.entries(row).map(([key, value]) => `${key}: ${value ?? "none"}`).join(", "));
        const text = rows.length
          ? `${QUESTIONS[question].meaning}${period}, money in PKR:\n${lines.join("\n")}${more ? "\nMore rows exist: raise limit or narrow the dates." : ""}`
          : `No rows match${period}. The period may have no such sales, or this company may have no sales data yet.`;
        return {
          content: [{ type: "text" as const, text }],
          structuredContent: { question, meaning: QUESTIONS[question].meaning, from: from ?? null, to: to ?? null, currency: "PKR" as const, rows, more },
        };
      }),
  );

  server.registerTool(
    "describe_schema",
    {
      title: "Describe the sales database",
      description:
        "Show how the sales database is designed: each table's purpose, columns, keys and how many rows the user's company has. " +
        "Use this when the user asks how the data is organized, what is stored, or how tables relate. " +
        "It returns the design, not the sales: for figures, call answer_business_question.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        tables: z.array(
          z.object({
            table: z.string(),
            purpose: z.string(),
            rows: z.int(),
            columns: z.array(z.object({ name: z.string(), type: z.string(), required: z.boolean() })),
            keys: z.array(z.string()),
          }),
        ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      reading(async () => {
        const tables = await readDb((db) => describeTables(db, identity.orgId));
        const text = tables
          .map((t) => `${t.table} (${t.rows} rows): ${t.purpose}\n  columns: ${t.columns.map((c) => `${c.name} ${c.type}`).join(", ")}\n  keys: ${t.keys.join("; ")}`)
          .join("\n");
        return { content: [{ type: "text" as const, text }], structuredContent: { tables } };
      }),
  );

  server.registerTool(
    "compare_designs",
    {
      title: "Compare the old spreadsheet with the database",
      description:
        "Run one question against both the company's original messy spreadsheet and the normalized tables, and report where the answers differ and why. " +
        "Use this only when the user asks about the old spreadsheet, about wrong or conflicting data in it (such as a customer with two cities), or why the database was redesigned. " +
        "For real business figures, call answer_business_question.",
      inputSchema: z.object({
        question: z
          .enum(COMPARISONS)
          .describe("customer_cities: which city each customer is in; revenue_by_city: revenue per city; revenue_by_product: revenue per product."),
      }),
      outputSchema: z.object({
        question: z.enum(COMPARISONS),
        meaning: z.string(),
        itemsCompared: z.int(),
        differences: z.array(z.object({ item: z.string(), spreadsheet: Value, normalized: Value })),
        anomalies: z.array(z.object({ kind: z.string(), explanation: z.string(), examples: z.array(z.string()) })),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ question }) =>
      reading(async () => {
        const result = await readDb((db) => compareDesigns(db, identity.orgId, question));
        if (result.itemsCompared === 0) return toolError(NO_DATA);
        const differences = result.differences.map((d) => `- ${d.item}: spreadsheet ${d.spreadsheet ?? "nothing"}, database ${d.normalized ?? "nothing"}`);
        const anomalies = result.anomalies.map((a) => `- ${a.kind}: ${a.explanation}${a.examples.length ? ` Found: ${a.examples.join(" | ")}` : ""}`);
        const text =
          `${result.meaning} ${differences.length} of ${result.itemsCompared} answers differ:\n${differences.join("\n")}\n` +
          `The database is the one to trust. Why the spreadsheet goes wrong:\n${anomalies.join("\n")}`;
        return { content: [{ type: "text" as const, text }], structuredContent: { ...result } };
      }),
  );

  server.registerTool(
    "list_company_members",
    {
      title: "List company members (admins only)",
      description:
        "List the people in the signed-in user's company, with each person's name, email and role (member or admin). " +
        "Only company admins may use this tool; for anyone else it returns a permission error.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        members: z.array(
          z.object({
            name: z.string(),
            email: z.string(),
            role: z.string().describe("member or admin"),
          }),
        ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      // The role check runs on the server on every call. Hiding a tool is not
      // enough: anyone who knows its name can still call it.
      if (identity.role !== "admin") {
        return toolError(
          "Permission denied (403): only company admins can list company members. Your role is member. Ask an admin of your company if you need this list.",
        );
      }
      // The company comes from the verified token, never from a tool argument.
      const { results } = await env.AUTH_DB.prepare(
        `SELECT u.name AS name, u.email AS email, m.role AS role
           FROM member m JOIN user u ON u.id = m.userId
          WHERE m.organizationId = ?
          ORDER BY m.role, u.name
          LIMIT 200`,
      )
        .bind(identity.orgId)
        .all<{ name: string; email: string; role: string }>();
      const lines = results.map((m) => `- ${m.name} <${m.email}> (${m.role})`);
      return {
        content: [{ type: "text", text: `${results.length} member(s) in your company:\n${lines.join("\n")}` }],
        structuredContent: { members: results },
      };
    },
  );

  return server;
}

// The handler holds no request data, so it is safe to create it once,
// when the Worker starts. It serves Streamable HTTP at /mcp.
export const mcpHandler = createMcpHandler(createServer);
