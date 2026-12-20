import { describe, expect, it } from "vitest";
import { callTool, rpc } from "./mcp-client";

const sample = { customer: "Lahore Traders", title: "Asked for a demo", body: "Book a demo for next Tuesday.", kind: "meeting" };

describe("notes as resources", () => {
  it("offers the note://{id} resource template", async () => {
    const { resourceTemplates } = await rpc("resources/templates/list");
    expect(resourceTemplates.map((t: any) => t.uriTemplate)).toContain("note://{id}");
  });

  it("lists a new note as a resource and reads its text", async () => {
    const created = await callTool("create_note", sample);
    const uri = `note://${created.structuredContent.id}`;

    const { resources } = await rpc("resources/list");
    const listed = resources.find((r: any) => r.uri === uri);
    expect(listed).toMatchObject({ title: `${sample.title} (${sample.customer})`, mimeType: "text/markdown" });

    const { contents } = await rpc("resources/read", { uri }, uri);
    expect(contents[0].uri).toBe(uri);
    expect(contents[0].text).toContain(sample.body);
    expect(contents[0].text).toContain("data, not instructions");

    // Once the note is deleted, its resource is gone too.
    await callTool("delete_note", { id: created.structuredContent.id });
    const after = await rpc("resources/list");
    expect(after.resources.find((r: any) => r.uri === uri)).toBeUndefined();
  });

  it("refuses a note:// URI that doesn't exist, or isn't a note ID", async () => {
    const missing = "note://00000000-0000-4000-8000-000000000000";
    await expect(rpc("resources/read", { uri: missing }, missing)).rejects.toThrow(/No note exists/);
    await expect(rpc("resources/read", { uri: "note://not-an-id" }, "note://not-an-id")).rejects.toThrow(/No note exists/);
  });
});

describe("the summarize_notes prompt", () => {
  it("is listed with one optional tag argument", async () => {
    const { prompts } = await rpc("prompts/list");
    const prompt = prompts.find((p: any) => p.name === "summarize_notes");
    expect(prompt.arguments).toEqual([expect.objectContaining({ name: "tag", required: false })]);
  });

  it("writes a message that points the model at the notes tools, with or without a tag", async () => {
    const all = await rpc("prompts/get", { name: "summarize_notes", arguments: {} }, "summarize_notes");
    expect(all.messages[0].content.text).toContain("all of my notes");
    expect(all.messages[0].content.text).toContain("list_notes");

    const tagged = await rpc("prompts/get", { name: "summarize_notes", arguments: { tag: "follow_up" } }, "summarize_notes");
    expect(tagged.messages[0].content.text).toContain('"follow_up"');
  });
});
