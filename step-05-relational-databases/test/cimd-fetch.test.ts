import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchClientMetadataResource } from "../src/cimd-fetch";

// We replace the global fetch with a fake that answers with a chosen status,
// so these tests never touch the network.
function fakeFetch(status: number, body: string | null = null, headers: Record<string, string> = {}) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body, { status, headers }));
}

afterEach(() => vi.restoreAllMocks());

const CLIENT_ID = "https://chatgpt.com/oauth/client.json";

describe("the CIMD fetcher", () => {
  for (const status of [301, 302, 303, 307, 308]) {
    it(`refuses a ${status} redirect instead of following it`, async () => {
      fakeFetch(status, null, { location: "https://evil.example/client.json" });
      await expect(fetchClientMetadataResource(CLIENT_ID)).rejects.toThrow(/redirect/);
    });
  }

  it("lets 304 Not Modified through, so a cached document can be revalidated", async () => {
    fakeFetch(304);
    const response = await fetchClientMetadataResource(CLIENT_ID, { headers: { "if-none-match": '"abc"' } });
    expect(response.status).toBe(304);
  });

  it("never asks fetch to follow redirects", async () => {
    const spy = fakeFetch(200, "{}");
    await fetchClientMetadataResource(CLIENT_ID);
    expect(spy.mock.calls[0]?.[1]?.redirect).toBe("manual");
  });

  it("returns a normal document", async () => {
    fakeFetch(200, '{"client_name":"ChatGPT"}', { "content-type": "application/json" });
    const response = await fetchClientMetadataResource(CLIENT_ID);
    expect(await response.json()).toEqual({ client_name: "ChatGPT" });
  });

  it("refuses plain HTTP, IP addresses and localhost", async () => {
    const spy = fakeFetch(200, "{}");
    for (const url of ["http://chatgpt.com/client.json", "https://127.0.0.1/c.json", "https://169.254.169.254/c.json", "https://localhost/c.json"]) {
      await expect(fetchClientMetadataResource(url)).rejects.toThrow(/public HTTPS/);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("refuses a document larger than 64 KB", async () => {
    fakeFetch(200, "x".repeat(70 * 1024));
    await expect(fetchClientMetadataResource(CLIENT_ID)).rejects.toThrow(/larger than/);
  });
});
