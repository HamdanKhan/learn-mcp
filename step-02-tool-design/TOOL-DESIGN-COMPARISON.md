# Bad tool vs good tools

The bad tool is in `src/bad-design-example.ts` (never registered). The good tools are in `src/index.ts`.

| What the model sees | Bad: `notes` | Good: `list_notes`, `get_note`, `create_note`, `delete_note` |
| --- | --- | --- |
| **Name** | One vague word. A user says "save a note about Karachi Foods", and the name gives the client nothing to match. | A verb plus a noun in the user's words, so a search for "delete note" finds `delete_note`. |
| **Description** | None. The model must guess what `action` means and when to call it. | Says what it does, when to use it, and which tool to use instead ("If you don't have the ID, call list_notes first"). |
| **Input schema** | `action` is any string, `data` is anything. The model can send `"remove"` or `"Delete"`, and the tool quietly does nothing. | Required fields, length limits, an enum for `kind` and a UUID check for `id`. A bad call fails at once with a clear message. |
| **Granularity** | Reading, adding, deleting and a hidden "clear everything" share one tool. | One job per tool, each with its own schema and annotations. |
| **Annotations** | None, so the host must treat a harmless read like a delete (or worse, a delete like a read). | Reads are `readOnlyHint`, `delete_note` is `destructiveHint`, so Claude can ask before deleting and skip asking for reads. |
| **Output** | One raw JSON string of every note, growing forever. | Structured content that matches an output schema, plus a short text summary. `list_notes` pages 20 titles at a time. |
| **Errors** | An unknown action "succeeds" silently. | `isError` with what went wrong and what to do next. |
| **State** | Kept in the Worker's memory, so notes vanish when another copy answers. | Kept in Workers KV, readable from every copy. |

**Why the good version gets called correctly more often:** the model never reads code. It picks a tool and fills in its arguments from the name, description and schema alone. The bad tool gives it almost nothing to go on, so it guesses, and nothing catches a wrong guess. The good tools spell out the choice, limit the inputs to what's valid, and when something does go wrong, tell the model how to recover.
