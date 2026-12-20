import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

// Better Auth's CIMD plugin needs a way to download a client's metadata document
// (for example https://chatgpt.com/oauth/client.json). Its ready-made fetcher is
// Node-only, so this is the Workers version.
//
// The client_id URL comes from whoever is connecting, so it is untrusted. Fetching
// a URL an attacker picks is the classic SSRF risk. Our defences:
// - HTTPS only, on a normal hostname (no IP addresses, no localhost).
// - Never follow redirects: a redirect could point somewhere we refused above.
//   304 Not Modified is not a redirect, so it is allowed: the plugin revalidates
//   a cached document with If-None-Match and expects 304 back.
// - A short timeout and a size limit, so a slow or huge reply can't tie us up.
// Workers can't reach private networks anyway, and Cloudflare resolves DNS
// itself, so the "resolve once and pin the address" rule is handled by the platform.

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 64 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function isRefusedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  // An IPv4 address, or an IPv6 address in brackets.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return true;
  return false;
}

export const fetchClientMetadataResource: ClientMetadataResourceFetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  if (url.protocol !== "https:" || url.username || url.password || isRefusedHost(url.hostname)) {
    throw new Error(`Refusing to fetch client metadata from ${url.origin}: it must be a public HTTPS address.`);
  }

  const response = await fetch(url, {
    ...init,
    method: "GET",
    redirect: "manual",
    signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS),
  });

  if (REDIRECT_STATUSES.has(response.status)) {
    throw new Error(`Client metadata at ${url.href} answered with a redirect (${response.status}); redirects are not followed.`);
  }
  if (response.status === 304 || !response.body) return response;

  // Read at most MAX_BYTES, then hand back an equivalent Response.
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new Error(`Client metadata at ${url.href} is larger than ${MAX_BYTES} bytes.`);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
};
