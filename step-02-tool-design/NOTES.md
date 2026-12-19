Live MCP URL: https://learn-mcp-step-02.talktohamdan.workers.dev/mcp

# Step 02: Designing Good Tools notes

The step 1 demo tools are replaced by four account-notes tools for Stockroom's sales reps, stored in Workers KV (namespace `learn-mcp-step-02-notes`, bound as `NOTES`). No auth yet, so every user shares the same notes until step 4.

## How it works

- `src/notes-store.ts` reads and writes notes in KV under `note:<id>`. A note's summary (everything but the text) is also saved as KV metadata, so `list_notes` never reads full notes.
- `src/index.ts` registers the tools:
  - `list_notes` (read only): a page of up to 50 summaries, with a cursor for the next page.
  - `get_note` (read only): one note in full. The text is labelled as data, not instructions.
  - `create_note`: customer, title, text and a `kind` enum (`call`, `meeting`, `follow_up`, `general`).
  - `delete_note` (destructive): deletes one note by ID.
- Every tool has an output schema and returns structured content plus a short text summary. Missing notes and invalid input return `isError` results that tell the model what to do next.
- `src/bad-design-example.ts` and `TOOL-DESIGN-COMPARISON.md` show a deliberately bad tool and why the good ones get picked correctly.

## Tests

`npm test` runs 8 tests in the Workers runtime: the tool list and annotations, a create, read, list and delete round trip, paging, a default `kind`, three kinds of recoverable error, and 20 concurrent creates that don't mix up.

## Tool selection in Claude and ChatGPT

Tested on 2026-12-11 with five prompts that don't name any tool.

| Prompt | Expected tool | Claude | ChatGPT |
| --- | --- | --- | --- |
| "Log a note for Karachi Foods: I called Ali, he wants a price list by Friday." | `create_note` | Right tool (not recorded at the time) | Right tool (not recorded at the time) |
| "What notes do I have?" | `list_notes` | Right tool (not recorded at the time) | Right tool (not recorded at the time) |
| "What did Ali at Karachi Foods want?" | `list_notes`, then `get_note` | Right tool (not recorded at the time) | Right tool (not recorded at the time) |
| "Add a follow-up for Lahore Traders: send samples next week." | `create_note` (kind `follow_up`) | `create_note` (`claude.png`) | `create_note`, saved as a follow-up (`chatgpt.png`) |
| "Remove the Lahore Traders note." | `delete_note` | `delete_note` (`claude.png`) | `delete_note` (`chatgpt.png`) |

Neither client asked before deleting, even though `delete_note` has `destructiveHint: true`. An annotation is only a hint: the client and the user's tool permissions decide whether to ask. A confirmation the server enforces comes in step 16 (elicitation).

## Practice questions

Practice:
1 B
2 A
3 C
4 D
5 A
6 B
7 A
8 A
9 C
10 D

## Reflection

- What I learned: 
  Isolation, Prompt injected, Stateless workers. 
- What was hard and how I got past it: 
  Its not hard the concept from software development overlap like SQL injection, XXS. 
- What I will learn next on my own:
  I read the agent factory book when ever required. 
