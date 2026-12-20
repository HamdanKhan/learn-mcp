Live MCP URL: https://learn-mcp-step-03.talktohamdan.workers.dev/mcp

# Step 03: Resources and Prompts notes

The step 2 notes server, now offering the same account notes all three MCP ways: four tools, one `note://{id}` resource per note, and one prompt, `summarize_notes`. It deploys as its own Worker, `learn-mcp-step-03`, with its own KV namespace, so step 2 keeps working while it is graded.

This step also moved from Wrangler to the Cloudflare CLI (`cf` 1.2): `cf migrate` turned `wrangler.jsonc` into `cloudflare.config.ts`, the Worker now builds with Vite and Cloudflare's Vite plugin 2.0, and the tests read `cloudflare.config.ts` through `@cloudflare/vitest-plugin` 1.13.

## The three MCP primitives, and who controls each

| Primitive | Who picks it | What it is | In this server |
| --- | --- | --- | --- |
| Tool | The **model** decides to call it | An action or query with typed input | `list_notes`, `get_note`, `create_note`, `delete_note` |
| Resource | The **app or the user** decides to attach it | Read-only data at a URI | `note://{id}`, one per note |
| Prompt | The **user** picks it, often from a slash menu | A ready-made first message, with arguments | `summarize_notes` (optional `tag`) |

## How it works

- `src/resources.ts` registers a resource template, `note://{id}`. `resources/list` shows up to 100 notes (title, customer, kind and date), and `resources/read` returns one note as Markdown, with the text labelled as data, not instructions. A URI that isn't a real note ID gets a clear "not found" error.
- `src/prompts.ts` registers `summarize_notes`. It does nothing by itself: it writes a message telling the model to find this week's notes with `list_notes`, read them with `get_note` (or the attached `note://` resource), group them by customer and list the follow-ups.
- `create_note` and `delete_note` call `mcpHandler.notify.resourcesChanged()`, which sends `notifications/resources/list_changed` so a client knows to fetch the resource list again.

## Why the notification only reaches some clients

The server is stateless: every request gets a fresh MCP server, and nothing is kept between requests. A client that wants notifications opens a long-lived `subscriptions/listen` request and keeps it open. `notify` publishes to an in-memory list of those open streams, and that list lives inside one copy of the Worker. So a notification only reaches clients whose listen stream is open on the same handler, in the same Worker copy that handled the create or delete. In production Cloudflare runs many copies, so many listeners would miss it.

That's fine for this step: the notification is only a hint to refresh, and any client that misses it still sees the right list the next time it calls `resources/list`, because the notes live in KV. Reaching every listener needs a shared place for the streams, such as a Durable Object (step 11) or Events (step 15).

### Watch it arrive locally

With `npm run dev` running, in one terminal (holds the stream open for 30 seconds):

```bash
curl -N --max-time 30 http://localhost:5173/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -H 'mcp-protocol-version: 2026-07-28' -H 'mcp-method: subscriptions/listen' -d '{"jsonrpc":"2.0","id":1,"method":"subscriptions/listen","params":{"notifications":{"resourcesListChanged":true},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{},"io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1.0.0"}}}}'
```

In a second terminal, while the first is still open:

```bash
curl http://localhost:5173/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -H 'mcp-protocol-version: 2026-07-28' -H 'mcp-method: tools/call' -H 'mcp-name: create_note' -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_note","arguments":{"customer":"Karachi Foods","title":"Test note","body":"Watching the notification."},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{},"io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1.0.0"}}}}'
```

The first terminal prints `notifications/subscriptions/acknowledged` straight away, then `notifications/resources/list_changed` when the note is created.

## Why MCP prompts are rarely used, and how skills differ

Prompts are still in the 2026-07-28 spec and not deprecated, but few servers ship them. A prompt only helps if the user knows it exists and picks it from a menu, and clients show prompts very differently (a slash command, an attach menu, or not at all). It is also fixed text sent once at the start, so the model can't reach for it later in the chat when it would help.

A skill served over MCP (step 10) is a set of instructions published as a `skill://` resource. The difference:

- **Who picks it:** the model, not the user. It sees a short description of each skill and loads one when the task matches.
- **When it loads:** only when needed, in the middle of a conversation, so it costs no context until then.
- **Why it works better across clients:** it is read with plain `resources/read`, which every client that supports resources can do, instead of depending on each client's prompt menu.

## Tool, resource or prompt? A review of every feature

| Feature | Kind | Why |
| --- | --- | --- |
| `list_notes` | Tool | The model needs to find notes on its own, with a cursor it chooses. |
| `get_note` | Tool | The model decides which note to read while working. It overlaps with the `note://` resource on purpose: clients that don't show resources still need a way to read a note. |
| `create_note` | Tool | It changes data. Resources are read-only, so anything with a side effect must be a tool. |
| `delete_note` | Tool | It removes data, marked `destructiveHint` so the host can ask the user first. |
| `note://{id}` | Resource | A rep chooses a specific note to bring into the chat. Fixed address, read-only, no side effects. |
| `summarize_notes` | Prompt | A manager's repeated request, picked by the user. It holds no logic, only the request. |

Suggestions: nothing needs to move today. If the summary instructions grow into a real procedure (how Stockroom wants weekly reports laid out), they should move to a skill in step 10. A later step could add a `notes://customer/{name}` resource template so a rep can attach all of one account's notes at once.

## Tests

`npm test` runs 13 tests in the Workers runtime: the 8 from step 2, plus 5 new ones. The new tests check the template is listed, a note appears in `resources/list` and reads back with its text, a deleted note disappears, a missing or malformed `note://` URI is refused, and the prompt is listed with an optional `tag` and builds the right message with and without one.

## Testing in the clients

1. If you add a note and at the some time ask it to query the resource list it will not include that last item in it. 
2. Some time it just save the notes as its own notes rather then the connector. 
3. The connector description should be discriptive, otherwise claudes own tool or other connector will take presendence. 

## Practice questions

1. A 
2. A 
3. B
4. C 
5. C
6. A
7. B
8. D
9. D
10. B
11. B
12. B
13. A
14. A
15. A

Score = 10/15, missed 1, 5, 8, 11, 14

## Reflection

- What I learned: I learned about MCP and tools, prompt and resources. 
- What was hard, and how I got past it: its confusing, things are mixing up. 
- What I will learn next on my own:
    will query claude about the practice questions. 
