# Step 00: Readiness check notes

Done when I have passed all 7 checks and documented them here. 

## Tool versions (checked 2026-12-05)

| Tool | Version | OK? |
| --- | --- | --- |
| Node.js | v26.12.1 | Yes (needs 24.22.1 or later) |
| npm | 12.2.2 | Yes |
| Git | 2.54.0 | Yes |
| Wrangler (`npx wrangler`) | 4.171.0 | Yes |

My fork: `HamdanKhan/learn-mcp` (a fork of `panaversity/learn-mcp`), cloned to `~/Documents/fde102/learn-mcp`.

## The seven checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Not yet: GitHub Desktop still to install, then commit, tag `step-00-done` and push this file myself | 15.1, 15.2 if I get stuck |
| 2. The terminal | Yes. Versions print, and `STOCKROOM_ENV` is empty in a new terminal because an environment variable only lives in the terminal that set it | Nothing needed |
| 3. Reading TypeScript | Not yet (1 of 3). I got the `await` question right; I missed that `.int()` rejects 2.5 before `fetch`, and that a 404 returns early through `!res.ok` | To read: 14.5, 14.7 (status codes), then retake |
| 4. HTTP, JSON and APIs | Yes. Status `200`, `content-type: application/json`, `default_branch` is `main`, and a missing repo gives `404` | Nothing needed |
| 5. SQL basics | Not yet. I got `Karachi Foods 500` but also listed Lahore; `WHERE` removes the 50 order before `GROUP BY`, so Lahore has no row | To read: 19.2, 19.3 (Blocks 2 and 3), then retake |
| 6. Keeping secrets safe | Not yet. I knew what `.gitignore` does; locally the key is in `.dev.vars`, in production `wrangler secret put NEON_URL`, and a leaked key is rotated first | To read: 14.7, 17.8, field guide F0, F1, F6, then retake |
| 7. Working with Claude in a Claude project | Partly. Project and thread work, skills are available, Claude made no commits. Still to check: project instructions say never commit or push | 12.1, 12.3, 12.8, 16.1 if needed |

## Reflection

- What I learned: About type check at function call.
- What was hard and how I got past it: was not hard but i cloud have paid more attention.
- What I will learn next on my own: I am following some FDE paths so i will learn then in parallel. 
