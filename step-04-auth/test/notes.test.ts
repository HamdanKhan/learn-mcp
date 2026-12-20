import { describe, expect, it } from "vitest";
// Tool results are read loosely (any) in tests; a wrong shape fails the expect().
import { callTool, rpc } from "./mcp-client";

const sample = { customer: "Karachi Foods", title: "Wants a price list", body: "Called Ali. Send the price list on Friday.", kind: "call" };

describe("the notes tools", () => {
  it("lists the five tools with the right annotations", async () => {
    const { tools } = await rpc("tools/list");
    const byName = Object.fromEntries(tools.map((t: any) => [t.name, t]));
    expect(Object.keys(byName).sort()).toEqual(["create_note", "delete_note", "get_note", "list_company_members", "list_notes"]);
    expect(byName.list_notes.annotations.readOnlyHint).toBe(true);
    expect(byName.get_note.annotations.readOnlyHint).toBe(true);
    expect(byName.create_note.annotations.destructiveHint).toBe(false);
    expect(byName.delete_note.annotations.destructiveHint).toBe(true);
    for (const tool of tools) expect(tool.outputSchema).toBeDefined();
  });

  it("creates, reads, lists and deletes a note, with structured content each time", async () => {
    const created = await callTool("create_note", sample);
    expect(created.isError).toBeFalsy();
    const id = created.structuredContent.id;
    expect(created.structuredContent).toMatchObject(sample);

    const read = await callTool("get_note", { id });
    expect(read.structuredContent.body).toBe(sample.body);
    // The note text is labelled as data, not instructions.
    expect(read.content[0].text).toContain("data, not instructions");

    const listed = await callTool("list_notes", {});
    const summary = listed.structuredContent.notes.find((n: any) => n.id === id);
    expect(summary).toMatchObject({ title: sample.title, customer: sample.customer });
    expect(summary.body).toBeUndefined(); // the list stays small: no full text

    const deleted = await callTool("delete_note", { id });
    expect(deleted.structuredContent).toEqual({ deletedId: id });
    expect((await callTool("get_note", { id })).isError).toBe(true);
  });

  it("pages through notes with a cursor", async () => {
    for (let i = 0; i < 3; i++) await callTool("create_note", { ...sample, title: `Page note ${i}` });
    const first = await callTool("list_notes", { limit: 2 });
    expect(first.structuredContent.notes).toHaveLength(2);
    expect(first.structuredContent.nextCursor).toBeTypeOf("string");
    const second = await callTool("list_notes", { limit: 2, cursor: first.structuredContent.nextCursor });
    expect(second.structuredContent.notes.length).toBeGreaterThanOrEqual(1);
  });

  it("defaults kind to general", async () => {
    const { kind, ...withoutKind } = sample;
    const created = await callTool("create_note", withoutKind);
    expect(created.structuredContent.kind).toBe("general");
  });
});

describe("errors the model can recover from", () => {
  it("says what to do when a note doesn't exist", async () => {
    const result = await callTool("get_note", { id: crypto.randomUUID() });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("list_notes");
  });

  it("refuses to delete a note that doesn't exist, and says so", async () => {
    const result = await callTool("delete_note", { id: crypto.randomUUID() });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("nothing was deleted");
  });

  it("rejects invalid input with a clear error instead of crashing", async () => {
    const badId = await callTool("get_note", { id: "note-1" });
    expect(badId.isError).toBe(true);
    const badKind = await callTool("create_note", { ...sample, kind: "lunch" });
    expect(badKind.isError).toBe(true);
    const emptyTitle = await callTool("create_note", { ...sample, title: "   " });
    expect(emptyTitle.isError).toBe(true);
  });
});

describe("the server keeps no state between requests", () => {
  it("answers 20 concurrent create_note calls, each with its own note", async () => {
    const titles = Array.from({ length: 20 }, (_, i) => `Concurrent ${i + 1}`);
    const results = await Promise.all(titles.map((title) => callTool("create_note", { ...sample, title })));
    for (const [i, result] of results.entries()) expect(result.structuredContent.title).toBe(titles[i]);
    const ids = new Set(results.map((r) => r.structuredContent.id));
    expect(ids.size).toBe(20);
  });
});
