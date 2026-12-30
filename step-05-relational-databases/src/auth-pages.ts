// The three small pages a person sees while connecting the server from Claude or
// ChatGPT. Better Auth's OAuth server redirects the browser here, with a signed
// query string ("oauth_query") that we must send back so it can continue the flow.
//
// Plain HTML and a few lines of script: no framework, nothing to build.

/** The page script shared by all three pages. */
const SCRIPT = `
// Keep only the signed part of this page's query string, exactly as Better Auth
// signed it (the same thing its browser client does).
function oauthQuery() {
  const params = new URLSearchParams(location.search);
  if (!params.has("sig")) return undefined;
  const names = new Set(params.getAll("ba_param"));
  const signed = new URLSearchParams();
  for (const [key, value] of params) {
    if (key === "sig" || key === "ba_param" || names.has(key)) signed.append(key, value);
  }
  return signed.toString();
}

// POST JSON to a Better Auth endpoint. If the answer has a URL to go to, go there.
async function post(path, body) {
  const message = document.getElementById("message");
  message.textContent = "";
  const response = await fetch("/api/auth" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, oauth_query: oauthQuery() }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    message.textContent = data.message || data.error_description || "Something went wrong. Please try again.";
    return null;
  }
  if (data.url) location.href = data.url;
  return data;
}
`;

/** A value as a JavaScript literal that is safe inside a <script> tag ("</script>" can't end it). */
function jsLiteral(value: string): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function page(title: string, body: string, script: string): Response {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Stockroom sales</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 26rem; margin: 3rem auto; padding: 0 1rem; color: #1f2328; }
  h1 { font-size: 1.4rem; }
  label { display: block; margin-top: 0.8rem; font-size: 0.9rem; }
  input, select { width: 100%; padding: 0.5rem; margin-top: 0.25rem; box-sizing: border-box; font-size: 1rem; }
  button { margin-top: 1.2rem; padding: 0.6rem 1rem; font-size: 1rem; cursor: pointer; }
  .secondary { background: none; border: none; color: #0969da; padding: 0; margin-top: 1rem; }
  #message { color: #cf222e; margin-top: 1rem; min-height: 1.2rem; }
  code { word-break: break-all; }
</style>
</head>
<body>
${body}
<p id="message" role="alert"></p>
<script>${SCRIPT}${script}</script>
</body>
</html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      // These pages must never be framed by another site (clickjacking).
      "x-frame-options": "DENY",
      "content-security-policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      "cache-control": "no-store",
    },
  });
}

/** Sign in, or create an account, with an email and a password. */
export function loginPage(): Response {
  return page(
    "Sign in",
    `<h1>Sign in to Stockroom sales</h1>
<form id="form">
  <label id="name-row" hidden>Your name <input id="name" autocomplete="name"></label>
  <label>Email <input id="email" type="email" required autocomplete="email"></label>
  <label>Password <input id="password" type="password" required minlength="10" autocomplete="current-password"></label>
  <button id="submit" type="submit">Sign in</button>
</form>
<button id="toggle" class="secondary" type="button">New here? Create an account</button>`,
    `
let signingUp = false;
document.getElementById("toggle").onclick = () => {
  signingUp = !signingUp;
  document.getElementById("name-row").hidden = !signingUp;
  document.getElementById("submit").textContent = signingUp ? "Create account" : "Sign in";
  document.getElementById("toggle").textContent = signingUp ? "Already have an account? Sign in" : "New here? Create an account";
};
document.getElementById("form").onsubmit = async (event) => {
  event.preventDefault();
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;
  if (signingUp) {
    const name = document.getElementById("name").value || email;
    await post("/sign-up/email", { name, email, password });
  } else {
    await post("/sign-in/email", { email, password });
  }
};`,
  );
}

/** Shown only to people in more than one company: which company is this connection for? */
export function selectCompanyPage(): Response {
  return page(
    "Choose a company",
    `<h1>Which company is this connection for?</h1>
<p>The app will only see this company's data.</p>
<form id="form">
  <label>Company <select id="org" required></select></label>
  <button type="submit">Continue</button>
</form>`,
    `
(async () => {
  const response = await fetch("/api/auth/organization/list");
  const orgs = await response.json();
  const select = document.getElementById("org");
  for (const org of orgs) select.add(new Option(org.name, org.id));
})();
document.getElementById("form").onsubmit = async (event) => {
  event.preventDefault();
  const organizationId = document.getElementById("org").value;
  const ok = await post("/organization/set-active", { organizationId });
  if (ok) await post("/oauth2/continue", { postLogin: true });
};`,
  );
}

/** Asks the signed-in person to allow (or deny) the app's access. */
export function consentPage(url: URL): Response {
  // Everything below is shown as text only; textContent never runs it as HTML.
  const clientId = url.searchParams.get("client_id") ?? "";
  const scope = url.searchParams.get("scope") ?? "";
  // Where the app will receive the sign-in code. Showing its host helps a person
  // spot an app pretending to be someone else (security review, step 04).
  let redirectHost = "";
  try {
    redirectHost = new URL(url.searchParams.get("redirect_uri") ?? "").host;
  } catch {
    redirectHost = "";
  }
  // A CIMD client's ID is an HTTPS URL whose host proves who published it.
  // A client from Dynamic Client Registration chose its own name, so we say so.
  const verifiedBy = clientId.startsWith("https://") ? new URL(clientId).host : "";
  return page(
    "Allow access",
    `<h1>Allow access to your company's sales?</h1>
<p><strong>App:</strong> <span id="client-name">an app</span></p>
<p id="verified"></p>
<p><strong>Sends you back to:</strong> <code id="redirect"></code></p>
<p><strong>It asks for:</strong> <span id="scopes"></span></p>
<p>It will be able to read the sales data of the company you chose, acting as you. It cannot change anything.</p>
<button id="allow" type="button">Allow</button>
<button id="deny" type="button" class="secondary">Deny</button>`,
    `
const verifiedBy = ${jsLiteral(verifiedBy)};
document.getElementById("verified").textContent = verifiedBy
  ? "Identified by its published description at " + verifiedBy + "."
  : "This app registered itself, so its name has not been checked. Only allow it if you started this connection.";
document.getElementById("redirect").textContent = ${jsLiteral(redirectHost)} || "(unknown)";
document.getElementById("scopes").textContent = ${jsLiteral(scope)} || "basic access";
(async () => {
  const response = await fetch("/api/auth/oauth2/public-client?client_id=" + encodeURIComponent(${jsLiteral(clientId)}));
  const client = response.ok ? await response.json() : {};
  document.getElementById("client-name").textContent = client.client_name || ${jsLiteral(clientId)} || "an app";
})();
document.getElementById("allow").onclick = () => post("/oauth2/consent", { accept: true });
document.getElementById("deny").onclick = () => post("/oauth2/consent", { accept: false });`,
  );
}
