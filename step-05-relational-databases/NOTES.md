Live MCP URL: https://learn-mcp-step-05.talktohamdan.workers.dev/mcp
Route: FDE Hackathon
Hours: in class 2 · at home 2 · total 4

# Step 05: Relational Databases and Normal Forms with Neon notes

The step 4 server, now with a real sales database. Sign-in stays in Cloudflare D1. Business data lives in Neon Postgres, built by numbered migrations in `db/migrations/`.

## Neon branches

| Branch | Used for |
| --- | --- |
| `step-05` (from the empty `production`) | This step's live server, kept as it is while it is graded. All four migrations ran cleanly on it while it was fresh and empty |
| `dev` | Trying migrations and queries first |

## The messy spreadsheet and its three problems

`0001_flat_sales.sql` loads the sheet as it arrived: 371 rows for 160 orders, repeating the customer's and the product's details on every row. `db/anomalies.sql` shows what goes wrong:

| Problem | What I saw |
| --- | --- |
| **Update anomaly** | Bismillah Traders moved to Lahore in July, but only some rows were changed: 49 rows say Multan and 11 say Lahore |
| **Insert anomaly** | Gwadar Seafoods could not be added without an order: `null value in column "order_no"` |
| **Delete anomaly** | Deleting Quetta Dry Fruits' only order also deleted their email and city |

## The walkthrough: 1NF, 2NF, 3NF

### First normal form (`0002`): one value per cell

- **Broken by:** `product_name`, `category`, `unit_price` and `quantity`. Six rows held several products in one cell, such as `Basmati Rice 5kg; Black Tea 500g`, matched to their prices only by position.
- **Fix:** one row per product per order, and prices and quantities become numbers. 371 rows became 383. The key is now company + order + product.

### Second normal form (`0003`): every column needs the whole key

- **Broken by:** `order_date`, `customer_name`, `customer_email` and `customer_city`, which need only the order, and `category`, which needs only the product.
- **Fix:** three tables: orders, products and order items. `quantity` and `unit_price` stay with the item, because they need both the order and the product.

### Third normal form (`0004`): no column depends on another non-key column

- **Broken by:** `customer_name` and `customer_city` on orders, which are facts about the customer, and the category name repeated on every product.
- **Fix:** `customers` and `categories` get their own tables, and orders and products point to them.
- **A decision:** Bismillah Traders had two cities and a customer row can hold only one. The migration takes the city that *first appeared* most recently (Lahore, in July), because a move brings in a new city. The latest order still said Multan, so "use the latest order" would have been wrong.

### The copy we keep on purpose

`order_items.unit_price` looks like a repeat of `products.list_price`, but it is a different fact: what the customer paid that day. Basmati Rice went from Rs 1,850 to Rs 2,000 in July. Without the copy, every earlier sale would change to the new price and the old totals would be wrong.

## ER diagram

```mermaid
erDiagram
  customers ||--o{ orders : places
  orders ||--|{ order_items : contains
  products ||--o{ order_items : "is sold in"
  categories ||--o{ products : groups

  customers {
    text org_id PK
    int customer_id PK
    text name
    text email "unique in the company"
    text city
  }
  categories {
    text org_id PK
    int category_id PK
    text name "unique in the company"
  }
  products {
    text org_id PK
    int product_id PK
    int category_id FK
    text name "unique in the company"
    numeric list_price "today's price"
  }
  orders {
    text org_id PK
    int order_id PK
    int customer_id FK
    date order_date
  }
  order_items {
    text org_id PK
    int order_id PK, FK
    int product_id PK, FK
    int quantity
    numeric unit_price "price paid, a copy on purpose"
  }
```

`org_id` is the company from step 4. It is part of every primary key and every foreign key, so an order can't point at another company's customer. The database refuses it (tested in `test/schema.test.ts`).

## The three read-only tools

| Tool | What it does |
| --- | --- |
| `answer_business_question` | Answers one of ten named questions (monthly revenue, top products, best customers and so on), with optional dates and a limit |
| `describe_schema` | Shows the tables, columns, keys and row counts |
| `compare_designs` | Runs one question on the old spreadsheet and on the new tables, and reports what differs and why |

- **No SQL from the model.** It picks a question by name. The SQL is fixed in `src/questions.ts`, and dates and limits are sent separately as parameters.
- **Read-only twice.** The tools only contain `SELECT`, and they run in a `READ ONLY` transaction, so Postgres would refuse a change anyway.
- **Own company only.** Every query filters by the company in the verified token. No tool takes a company as input. Step 6 adds row-level security, so the database enforces this too.

The notes tools, the note resources, the prompt and the KV binding from steps 2 to 4 are gone.

## Tests

`npm test` starts a temporary Postgres on my computer (it needs Postgres installed), runs the real migrations, seeds two companies and deletes everything afterwards. A mock would not catch a wrong SQL statement.

## Commands

- `npm run db:migrate`: apply new migrations to the database in `.dev.vars` (the `dev` branch)
- `npm run db:seed -- <company id>`: copy the sample sales into a company

## Testing in the clients

- Both the llm ChatGPT and claude give the same result. 
- Except for the time when one chat windows had some different context due to previous question about some figures from november, when I query for the complete years it returned the result for november. Then I had to make the prompt explictily ask for figures for complete year.

## Practice

Practice: 1 D, 2 A, 3 A, 4 D, 5 A, 6 B, 7 B, 8 D, 9 A, 10 A, 11 A, 12 A, 13 C, 14 B, 15 D

## Reflection

- What I learned: even with so much expriance with production databases i still missed cases most probally have to pay attention.
- What was hard, and how I got past it: scnerios question was hard
- What I will learn next on my own: probally read up on claude reading suggestions.
