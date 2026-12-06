Live MCP URL: https://learn-mcp-step-01.talktohamdan.workers.dev/mcp

# Step 01: Hello World notes

A minimal remote MCP server on Cloudflare Workers with two tools, `greet` and `get_time`, served over Streamable HTTP at `/mcp`. No auth yet.

## How it works

- `src/index.ts` creates the MCP handler once, at module level. For every request, the handler calls `createServer()`, which builds a fresh `McpServer` and registers the tools. Nothing about a request is kept in module scope, so any copy of the Worker can answer any call.
- Each tool has a name, a description (written for the model) and a Zod input schema. Zod rejects bad input (for example an empty name) before the tool's code runs.
- `get_time` returns a clear, recoverable error for an unknown timezone, so the model can fix its input and retry.

## Run, test and deploy

Run these inside `step-01-hello-world/`:

```bash
npm install          # install the pinned dependencies
npm run dev          # local server at http://localhost:8787/mcp
npm run typecheck    # wrangler types && tsc (type-check only)
npm test             # Vitest in the Workers runtime
npm run deploy       # wrangler deploy (needs `npx wrangler login` first)
```

To inspect it locally, start `npm run dev`, then run `npx @modelcontextprotocol/inspector@2.18.0`, choose Streamable HTTP and connect to `http://localhost:8787/mcp`.

## What I tested

- MCP Inspector: listed both tools, called `greet` with my name, and saw an empty name rejected with "Too small: expected string to have >=1 characters".
- The stateless test (`test/stateless.test.ts`) sends 20 concurrent `greet` calls with different names and checks that each reply has its own name. When a variable was moved to module scope on purpose, User1 got "Hello, User20!", and the test failed.
- Claude: connected as a custom connector and called `greet` (screenshot `claude.png`). Claude only called `greet` when I asked it to use the connector, because it can greet without a tool. A tool should give the model something it can't do by itself.
- ChatGPT: connect as a custom MCP server and call `greet` (screenshot `chatgpt.png`).

## Practice questions

Practice: (write your ten answers here before opening the answers, then mark them)

1. B
2. D
3. A
4. C 
5. A
6. C
7. B
8. D
9. B
10. C

## Reflection

- What I learned: a lot made a mcp never done that before.
- What was hard, and how I got past it: not hard just need attention to figure things out.
- What I will learn next on my own: Other resources on FDE.
