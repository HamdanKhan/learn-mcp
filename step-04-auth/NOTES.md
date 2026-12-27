Live MCP URL: https://learn-mcp-step-04.talktohamdan.workers.dev/mcp

# Step 04: Adding Authorization with Better Auth and D1 notes

The step 3 notes server, now behind sign-in. People sign in with an email and a password, every user belongs to a company with a role (`member` or `admin`), and each user sees only their own notes. It deploys as its own Worker, `learn-mcp-step-04`, with its own KV namespace (`learn-mcp-step-04-notes`) and its own D1 sign-in database (`learn-mcp-step-04-auth`).

## How a sign-in works

1. Claude or ChatGPT calls `/mcp` without a token. The server answers `401` with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"`.
2. The app reads that document, which names our authorization server (`/api/auth`), then reads `/.well-known/oauth-authorization-server/api/auth` to find the authorize and token endpoints.
3. The app identifies itself. Claude used a **Client ID Metadata Document** (its client ID is `https://claude.ai/oauth/mcp-oauth-client-metadata`, checked in the D1 `oauthClient` table); ChatGPT uses `https://chatgpt.com/oauth/client.json`. Dynamic Client Registration is still switched on as the fallback the spec allows, for older clients.
4. The browser opens `/login`. A first sign-up creates a personal company with the user as admin. A user in more than one company picks one on `/select-company`. Then `/consent` asks them to allow the app.
5. The app gets a JWT access token whose audience is exactly our `/mcp` URL and which carries the chosen company (`https://stockroom.app/claims/org`).
6. On every `/mcp` call, `requireMcpAuth` checks the token's signature, issuer, audience and expiry. Then the server looks up the user's **current role** in D1 and passes `{ userId, orgId, role }` to the tools.

## Where each piece lives

| File | Job |
| --- | --- |
| `src/auth-options.ts` | Better Auth's settings and plugins (`organization`, `jwt`, `mcp`, `cimd`), shared with `auth.cli.ts` so the D1 schema always matches |
| `src/auth.ts` | The Worker's Better Auth instance, on D1 |
| `src/cimd-fetch.ts` | Our Workers fetcher for Client ID Metadata Documents |
| `src/auth-pages.ts` | The sign-in, choose-company and consent pages |
| `src/identity.ts` | Turns verified token claims into a user, company and role |
| `src/index.ts` | Routing: `/mcp` behind `requireMcpAuth`, `/api/auth/*` and `/.well-known/*` to Better Auth |
| `src/server.ts` | The MCP server: notes tools, resources, prompt, `list_company_members` |
| `migrations/` | The D1 schema, generated with `npx auth generate` |

## Security review (instruction 8)

Checked, and fine:

- **Token validation:** signature (our own JWKS, read in-process), issuer, audience (`/mcp` only, so a token for another server is refused) and expiry (one hour). Made-up tokens get `401` (tested).
- **Identity:** user and company come only from the verified token; no tool takes a company or user ID. The role is read from D1 on every request, so a demotion or removal applies on the next call (tested).
- **Notes isolation:** keys are `org:<orgId>:user:<userId>:note:<id>`, so a guessed ID from another user or company finds nothing (tested).
- **Secrets:** `BETTER_AUTH_SECRET` is a Worker secret and lives locally in the git-ignored `.dev.vars`; only `.dev.vars.example` with a placeholder is committed.
- **CIMD fetcher:** HTTPS only, no IP addresses or localhost, redirects 301, 302, 303, 307 and 308 refused, 304 Not Modified allowed (Better Auth revalidates with If-None-Match), 5 second timeout, 64 KB limit. One test per case.
- **CORS:** `/mcp` allows any origin, which is safe because it uses bearer tokens, not cookies. Better Auth's own endpoints only trust our origin, and its cookies are `Secure` and `SameSite=Lax` on the deployed URL.
- **Pages:** `X-Frame-Options: DENY` and a CSP with `frame-ancestors 'none'`, so another site can't frame the consent page. Values from the URL are escaped before they go into the page script (tested).

Found and fixed:

- **Consent page showed only a client ID.** A client from Dynamic Client Registration picks its own name and redirect address, so the page now shows the app's name, the host it will send the user back to, and either "identified by its published description at <host>" (CIMD) or a warning that the app registered itself.
- **No shared rate limit on sign-in.** Better Auth's default rate limiter counts in memory, and each Worker copy has its own memory. It now counts in D1 (`rateLimit: { storage: "database" }`, migration `0002_rate_limit.sql`).

Left for later steps (known, accepted for now):

- No email verification: someone can sign up with an address they don't own. They only get their own empty personal company, so they see nobody else's data. Needs an email sender.
- Open Dynamic Client Registration: anyone can register a client. Kept as the spec's fallback; the consent page warning covers it. Could be turned off once every client we support uses CIMD.
- `list_changed` notifications go to every listener on the same Worker copy. They carry no note content, only "the list changed", and each listener then lists only its own notes.

## Enterprise-Managed Authorization vs SSO

Authentication is done by the IdP.
Authorization is done by betterauth and our servers database role checks.

### How Enterprise-Managed Authorization works (the ID-JAG flow)

1. The employee signs in to the AI app (for example Claude) through their company's IdP, as normal SSO.
2. The AI app asks the IdP for a pass to our server. The IdP checks the admin's policy: is this employee allowed to use this connector? If yes, it returns an **ID-JAG** (Identity Assertion JWT Authorization Grant), a short-lived JWT signed by the IdP and addressed to our authorization server.
3. The AI app sends the ID-JAG to our token endpoint (the JWT bearer grant). There is no sign-in page and no consent page.
4. Our server checks it and, if it is good, issues one of **our own** access tokens for `/mcp`, the same kind Claude gets today.

### What our auth server would need to accept an ID-JAG

- **Signature:** verify it with the IdP's published keys (its JWKS), and only for an IdP that a company has linked to its organization.
- **Issuer (`iss`):** must be that linked IdP, nobody else.
- **Audience (`aud`):** must be our authorization server, so a pass meant for another service is refused. Its resource must be our `/mcp`.
- **Expiry (`exp`):** must not have passed. It is short-lived, and its ID (`jti`) should be used only once.
- **Client:** the app presenting it must be the app it was issued to.
- **Map it to our user and company:** find the user by the IdP's subject (`sub`) for that company, or by email for someone who already has an account, and check they are a member of that company.
- **Then issue our own token**, with the company inside it. Roles still come from our D1 on every request.

### Does Better Auth support it?

Not yet. I searched Better Auth 1.7.31 (`better-auth`, `@better-auth/oauth-provider`, `@better-auth/mcp`) and found no ID-JAG or JWT bearer grant support, so I did not build it.

### What stays the same either way

Whether people sign in with a password, with SSO, or arrive with EMA, our server still decides their company and role and which notes they can see.

## Tests

38 tests pass (`npm test`): the 401 and discovery documents, the consent page, personal company on sign-up, role changes applied at once, notes isolation across users and companies, the admin-only tool, and the CIMD fetcher. I also ran the full OAuth flow by script against `npm run dev`: register, sign up, consent, token, then call tools.

## Testing in the clients

Used CIMD Claude's client ID was https://claude.ai/oauth/mcp-oauth-client-metadata and 
ChatGPT's was https://chatgpt.com/oauth/client.json. 
Each one opened Stockroom sign-in page, then the Allow access page.

Asked Claude "create a note about Karachi Foods" and it saved "Wants a price list on Friday".
Asked Claude "list my company members" and it showed me as the only member, as admin.
ChatGPT, signed in as the same user, listed that same single note.
That shows notes follow the signed-in user, not the app.
ChatGPT in simple prompt did not used the connector. After selecting learn-mcp-step-04 in a new chat fixed it.

Screenshots: `claude.png` (the note created in Claude), `claude-members.png` (the admin-only tool, email blacked out) and `chatgpt.png` (the same note listed in ChatGPT).

## Practice questions

1. D
2. C
3. D
4. A
5. B
6. C
7. A
8. C
9. C
10. A
11. B
12. D
13. C
14. A
15. A

## Defence video

[_Learn MCP Bootcamp – Step 04 Defence: Sign-in with Better Auth (Hamdan Khan)_](https://youtu.be/wSiHxK1n3HQ)

## Reflection

The company comes from the token because the token is verified by our server (Org server). 
Recording the result makes it difficult because the thoughts has to accumulated and digested before they can be presented.  
Want to learn OAuth in detail.