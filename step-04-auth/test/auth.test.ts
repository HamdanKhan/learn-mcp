import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { auth } from "../src/auth";
import { IdentityError, resolveIdentity, type Identity } from "../src/identity";
import { ORG_CLAIM } from "../src/auth-options";
import { callTool } from "./mcp-client";

const ORIGIN = "http://localhost:5173";

/** Sends a request through the Worker's real front door (src/index.ts). */
function workerFetch(path: string, init?: RequestInit): Promise<Response> {
  const worker = exports.default;
  if (!worker) throw new Error("The Worker has no default export.");
  return worker.fetch(new Request(ORIGIN + path, init));
}

/** Adds a user and their membership straight into the test's D1. */
async function addMember(userId: string, orgId: string, role: "member" | "admin", name = userId): Promise<void> {
  const now = new Date().toISOString();
  await env.AUTH_DB.batch([
    env.AUTH_DB.prepare("INSERT OR IGNORE INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)").bind(orgId, orgId, orgId, now),
    env.AUTH_DB.prepare(
      "INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)",
    ).bind(userId, name, `${userId}@example.com`, now, now),
    env.AUTH_DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)").bind(
      crypto.randomUUID(),
      orgId,
      userId,
      role,
      now,
    ),
  ]);
}

describe("the /mcp endpoint requires sign-in", () => {
  it("answers 401 with a WWW-Authenticate header that points to the discovery document", async () => {
    const response = await workerFetch("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource`);
  });

  it("refuses a made-up token", async () => {
    const response = await workerFetch("/mcp", {
      method: "POST",
      headers: { authorization: "Bearer not-a-real-token", "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(response.status).toBe(401);
  });

  it("publishes protected-resource metadata naming /mcp and our authorization server", async () => {
    const response = await workerFetch("/.well-known/oauth-protected-resource");
    expect(response.status).toBe(200);
    const metadata = (await response.json()) as { resource: string; authorization_servers: string[] };
    expect(metadata.resource).toBe(`${ORIGIN}/mcp`);
    expect(metadata.authorization_servers).toEqual([`${ORIGIN}/api/auth`]);
  });

  it("publishes authorization-server metadata that prefers CIMD and keeps DCR as a fallback", async () => {
    const response = await workerFetch("/.well-known/oauth-authorization-server/api/auth");
    expect(response.status).toBe(200);
    const metadata = (await response.json()) as Record<string, unknown>;
    expect(metadata.client_id_metadata_document_supported).toBe(true);
    expect(metadata.registration_endpoint).toBe(`${ORIGIN}/api/auth/oauth2/register`);
    expect(metadata.code_challenge_methods_supported).toContain("S256");
  });

  it("serves the sign-in page", async () => {
    const response = await workerFetch("/login");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Sign in to Stockroom notes");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });
});

describe("the consent page", () => {
  it("says when an app's name is unchecked (Dynamic Client Registration)", async () => {
    const page = await (await workerFetch("/consent?client_id=abc123&redirect_uri=https%3A%2F%2Fevil.example%2Fcb")).text();
    expect(page).toContain("registered itself");
    expect(page).toContain('"evil.example"');
  });

  it("names the host that published a CIMD client's description", async () => {
    const id = encodeURIComponent("https://chatgpt.com/oauth/client.json");
    const page = await (await workerFetch(`/consent?client_id=${id}`)).text();
    expect(page).toContain('const verifiedBy = "chatgpt.com"');
  });

  it("can't be tricked into running a script through the query string", async () => {
    const page = await (await workerFetch("/consent?client_id=%3C%2Fscript%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E")).text();
    expect(page).not.toContain("<script>alert(1)");
  });
});

describe("companies and roles", () => {
  it("gives a new user a personal company where they are admin", async () => {
    const result = await auth.api.signUpEmail({
      body: { name: "Sana", email: `sana-${crypto.randomUUID()}@example.com`, password: "a-long-password-123" },
    });
    const row = await env.AUTH_DB.prepare("SELECT role FROM member WHERE userId = ?").bind(result.user.id).first<{ role: string }>();
    expect(row?.role).toBe("admin");
  });

  it("reads the role from the database on every request, so a demotion or removal applies at once", async () => {
    await addMember("user-dana", "org-dana", "admin");
    const claims = { sub: "user-dana", [ORG_CLAIM]: "org-dana" };
    expect((await resolveIdentity(claims, env.AUTH_DB)).role).toBe("admin");

    await env.AUTH_DB.prepare("UPDATE member SET role = 'member' WHERE userId = ?").bind("user-dana").run();
    expect((await resolveIdentity(claims, env.AUTH_DB)).role).toBe("member");

    await env.AUTH_DB.prepare("DELETE FROM member WHERE userId = ?").bind("user-dana").run();
    await expect(resolveIdentity(claims, env.AUTH_DB)).rejects.toBeInstanceOf(IdentityError);
  });

  it("refuses a token that names no company", async () => {
    await expect(resolveIdentity({ sub: "user-x" }, env.AUTH_DB)).rejects.toBeInstanceOf(IdentityError);
  });
});

describe("each user sees only their own notes", () => {
  const alice: Identity = { userId: "user-alice2", orgId: "org-one", role: "member" };
  const bob: Identity = { userId: "user-bob", orgId: "org-one", role: "member" }; // same company, other user
  const carol: Identity = { userId: "user-alice2", orgId: "org-two", role: "member" }; // same user ID, other company

  it("doesn't let another user read, list or delete a note, even with its exact ID", async () => {
    const created = await callTool("create_note", { customer: "Karachi Foods", title: "Alice's secret", body: "Only Alice." }, alice);
    const id = created.structuredContent.id;

    for (const other of [bob, carol]) {
      expect((await callTool("get_note", { id }, other)).isError).toBe(true);
      expect((await callTool("delete_note", { id }, other)).isError).toBe(true);
      const listed = await callTool("list_notes", {}, other);
      expect(listed.structuredContent.notes.find((n: any) => n.id === id)).toBeUndefined();
    }
    // Alice still has her note.
    expect((await callTool("get_note", { id }, alice)).structuredContent.title).toBe("Alice's secret");
  });

  it("stores notes under org:<orgId>:user:<userId>:note:<id>", async () => {
    const created = await callTool("create_note", { customer: "Lahore Traders", title: "Key check", body: "Where am I?" }, alice);
    const key = `org:org-one:user:user-alice2:note:${created.structuredContent.id}`;
    expect(await env.NOTES.get(key)).not.toBeNull();
  });
});

describe("list_company_members is for admins only", () => {
  it("returns a 403-style error to a member", async () => {
    const member: Identity = { userId: "user-m", orgId: "org-roles", role: "member" };
    const result = await callTool("list_company_members", {}, member);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("403");
  });

  it("lists only the admin's own company", async () => {
    await addMember("user-admin", "org-roles", "admin", "Ayesha");
    await addMember("user-m", "org-roles", "member", "Bilal");
    await addMember("user-outsider", "org-elsewhere", "admin", "Outsider");
    const admin: Identity = { userId: "user-admin", orgId: "org-roles", role: "admin" };
    const result = await callTool("list_company_members", {}, admin);
    expect(result.isError).toBeFalsy();
    const names = result.structuredContent.members.map((m: any) => m.name).sort();
    expect(names).toEqual(["Ayesha", "Bilal"]);
  });
});
