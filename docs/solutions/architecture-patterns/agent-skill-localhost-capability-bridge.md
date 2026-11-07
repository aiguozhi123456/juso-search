---
title: Bridge a General Agent Skill to Chrome MV3 Without Exposing BYOK Keys
date: 2026-07-15
last_updated: 2026-09-14
category: architecture-patterns
module: agent-skill-localhost-bridge
problem_type: architecture_pattern
component: assistant
severity: high
applies_when:
  - "A local Agent needs to invoke capabilities owned by a Chrome MV3 extension"
  - "Stored BYOK keys must remain readable only by the extension background worker"
  - "The integration should be portable across Agent Skills clients without a persistent daemon"
  - "Search-engine results require a real browser profile and rendered SERP DOM"
tags:
  - agent-skill
  - chrome-mv3
  - localhost-bridge
  - capability-security
  - byok
  - provider-search
  - serp-extraction
  - background-tabs
---

# Bridge a General Agent Skill to Chrome MV3 Without Exposing BYOK Keys

## Context

Juso stores provider keys in `chrome.storage.local` and permits only the background worker to read them. A local Agent also needs provider search, provider discovery, and natural-result search on the extraction-capable engine subset (currently all nine registered engines — google/bing/baidu/douyin/xiaohongshu/bilibili/yandex/duckduckgo/weixin — each ship a real extractor; see `engine-capability-is-per-registry-not-per-id-union.md`) without receiving those keys.

A Chrome MV3 extension cannot directly act as a general MCP stdio server: it has no Agent-controlled stdin/stdout, cannot listen on a local server socket, and its service worker lifecycle belongs to Chrome. A separate process also cannot safely or portably parse an extension profile to read `chrome.storage.local`; doing so would break the worker-only BYOK boundary.

The solution is a portable Agent Skill whose short-lived Python script creates a one-shot loopback capability channel. The script never receives a provider key.

## Guidance

### Use a short-lived capability bridge

The request path is:

```text
Agent
  -> Python Skill binds 127.0.0.1 on an OS-assigned port
  -> script generates a one-time token and requestId
  -> Chrome opens chrome-extension://<id>/bridge.html#v=1&p=<port>&t=<token>
  -> bridge.html clears the fragment and messages the background worker
  -> worker POSTs /v1/claim to obtain the request
  -> worker executes the action
  -> worker POSTs /v1/complete with the validated reply
  -> if the worker rejects the claim (invalid provider/engine id, bridge disabled, untrusted sender) it POSTs /v1/abort so the script fails fast instead of timing out
  -> after successful argument parsing, the script prints one JSON result and exits
```

The Skill package lives in `skills/juso-search/`. Its frontmatter and relative `scripts/` layout use the common Agent Skills subset supported by Codex, Claude Code, and OpenCode. The Python 3.11 script uses only the standard library.

### Treat the token as a narrow, one-time capability

Each invocation:

- binds only `127.0.0.1`, never `0.0.0.0`, a LAN address, or hostname-based `localhost`;
- uses an OS-assigned random port, a high-entropy token, and a separate request ID;
- accepts only `POST /v1/claim`, `POST /v1/complete`, and `POST /v1/abort`;
- checks the exact `Host`, Bearer token, protocol version, request ID, action schema, and reply schema;
- makes claim idempotent and complete single-use;
- closes the server and destroys the capability after completion or timeout; daemonized request threads and per-connection timeouts prevent an incomplete local request from holding shutdown open.

`/v1/abort` is the fast-failure back-channel: `entrypoints/bridge/main.ts` calls it on fragment parse failure (via `notifyAbort`) and on claim-side rejection (`!result.ok` — invalid provider/engine id, bridge disabled, untrusted sender), so the script fails in seconds with `bridge aborted: <reason>` instead of burning its full timeout. See `agent-bridge-skill-contract-drift.md` (Bug 3) and `skill-mcp-vocabulary-decoupling.md` (change F).

The extension constructs `http://127.0.0.1:<validated-port>/v1/...` itself. It never accepts a callback URL, hostname, scheme, path, or redirect from the claim. The manifest therefore needs only `http://127.0.0.1/*`, not `<all_urls>`.

The token is passed in the extension-page fragment rather than the query string. `entrypoints/bridge/main.ts` saves and immediately clears the fragment before messaging the worker. This reduces incidental exposure but does not replace short lifetime, single use, and strict authentication.

### Keep the bridge page unprivileged

`bridge.html` only parses bridge credentials and calls the typed `agentBridgeClaim` message. It does not read storage, execute searches, or post results.

Before using the credentials, `entrypoints/background.ts` verifies that the sender ID is the current extension, the origin is the current extension origin, and the path is exactly `/bridge.html`. The worker then checks a total capability switch (`agentBridgeEnabled`, default off) and returns `{ ok: false }` without proceeding if the user has not opted in. Only then does it inject the existing provider gateway, declassified provider-list and engine-list handlers, and a wrapped engine-search executor into `lib/agent-bridge.ts` — the wrapper checks a second sub-switch (`engineSearchEnabled`, default off) so third-party-page extraction can be denied independently of provider search and the discovery lists; since the site/aggregate exposure the sub-switch is capability-scoped (engine-search, site-instance searches, and engine-member aggregate searches), not one-action-scoped (see `agent-aggregate-engine-member-gating.md`). See `default-off-capability-gating-for-cws-compliance.md` for why both gates must ship off by default.

The bridge action surface is additive: six actions at the protocol-2 baseline (provider `search`/`list-providers`, instance `search-instance`/`list-instances`, engine `engine-search`/`list-engines`), extended in 2026-09-14 by the site/aggregate quartet `list-sites`/`search-site`/`list-aggregates`/`search-aggregate` (recipe: `agent-bridge-source-instance-exposure.md`). The authoritative set is always discovered at runtime via the `list-*` actions — prose enumerations are informational, never contractual. `list-providers` returns only provider IDs, answer capability, and configured status; `list-engines` returns only engine IDs. Both are the discovery surface for the bridge vocabulary — ids are never hardcoded in the Python skill or MCP server, they are fetched at runtime (see `skill-mcp-vocabulary-decoupling.md`). Provider search still flows through `lib/gateway/search-core.ts` (consumed via the `@/lib/gateway` barrel), so key access, normalization, caching, and error mapping remain identical to extension UI searches.

### Define claim direction and deadlines precisely

The extension initiates claim with an authenticated, empty POST:

```http
POST /v1/claim
Authorization: Bearer <token>
```

The local script returns the claim JSON. Requiring a JSON body or `Content-Type` on this first request is a protocol mismatch: the worker is asking for the request, not sending it.

Action cancellation and completion delivery use separate abort controllers. If the action deadline expires, its signal is permanently aborted; reusing it for `/v1/complete` prevents even the timeout result from reaching the script. Juso gives the action its main deadline and completion a short independent deadline.

Cancellation propagates through `lib/gateway/search-core.ts`, `lib/providers/http.ts`, and `lib/mcp-client.ts` as a best-effort client-side abort. A provider may already have received and billed the request, so cancellation cannot promise billing avoidance. The gateway rechecks the signal after the adapter returns and before cache writes, preventing a response that lost the timeout race from being cached.

### Use real tabs for conventional search engines

Provider APIs are appropriate for worker `fetch`. Search-engine SERPs are not: their content depends on the real Chrome profile, locale, cookies, challenge state, navigation, and rendered DOM.

`lib/engine-search.ts` therefore creates an inactive temporary tab from a registered engine's URL builder (with a best-effort `tabs.update({ active: false })` on hosts that still focus background creates). It waits for the created tab—not any tab—to finish loading, retries briefly until the dedicated content script is ready, validates the response's request ID, engine, query, and shape, and makes a best-effort removal of only that temporary tab in `finally` (unless the user already closed it).

The load wait registers `tabs.onUpdated` and then rechecks `tabs.get` to avoid missing a completion event that fires between tab creation and listener registration. Tab removal, load timeout, abort, and generic extract failures are **orchestration** error kinds (`tab-closed`, `timeout`, `aborted`, `extract-failed`), separate from page-state kinds—do not collapse them into `unsupported-layout`.

`entrypoints/engine-extractor.content.ts` is separate from the SERP switch-bar UI. It runs only on approved engine hosts (the injection surface covers every registered engine host; actual extraction support is a per-engine subset — see `engine-capability-is-per-registry-not-per-id-union.md`), accepts the internal extraction message, verifies the expected engine and query, waits briefly for results or a challenge state, and calls the engine-specific pure extractor.

### Extract natural results conservatively

The engine result contract is deliberately small:

```json
{
  "engine": "google",
  "query": "example",
  "results": [
    {"title": "Example", "url": "https://example.com/", "snippet": "..."}
  ]
}
```

Juso does not fetch result pages; the Agent uses its own `web_fetch` after selecting a URL. The extractor also does not claim support for AI Overview, knowledge panels, advertisements, or featured cards.

Each engine owns its natural-result DOM contract:

- Google limits candidates to natural-result blocks under `#rso` and excludes AI, knowledge, answer, PAA, and advertisement blocks. Scanning every `h3` under the whole search page incorrectly captures special cards.
- Bing accepts natural `#b_results li.b_algo` blocks and excludes answer, advertisement, pagination, and message modules.
- Baidu accepts ordinary result containers under `#content_left`, excludes `.result-op` and advertisements, and resolves destinations from local DOM only (`mu` → `data-mdurl` → `data-log` mu → `sc_vurl` → bare external href), skipping `/link` and `/from/` shells and `nourl` placeholders without network follow-redirect.

Redirect decoding requires both the expected path and engine hostname. An external site may legitimately have `/url?q=...` or `/ck/a?u=...`; path-only decoding would silently rewrite its URL.

Page-state errors (`challenge`, `consent`, `unsupported-layout`, `no-results`) and orchestration errors (`tab-closed`, `timeout`, `aborted`, `extract-failed`) are explicit failures with nonzero CLI exit status. They are not successful empty result sets. See `docs/solutions/logic-errors/engine-search-orchestration-errors-and-baidu-url-extraction.md`.

### Single-source template and in-extension download

The skill is now distributed from one source rather than hand-maintained copies: `public/agent-skill/` is the single template, `scripts/gen_skills.py` renders the two repo-published dirs under a drift lock, and the in-extension download stamps `browser.runtime.id` at runtime. The full design — template, generator, drift lock, runtime id stamping, and the two-channel model — is documented in [`agent-skill-distribution-pipeline.md`](agent-skill-distribution-pipeline.md).

### MCP server variant (stdio)

The MCP server is an **alternative to the CLI skill** — use one or the other, not both. It is pip-distributed as `juso-search` and speaks standard MCP over stdio. MCP-native clients (Claude Desktop, Cursor, Cline, Claude Code) configure it in their own `mcp.json` through `command`/`args`/`env`; the `env` block carries `JUSO_BROWSER_PATH` (required; `JUSO_CHROME_PATH` is accepted as a legacy alias) plus `JUSO_EXTENSION_ID` **or** `JUSO_BRIDGE_URL` (at least one; the URL form is required for Firefox, which cannot be resolved from an extension id) and optional `JUSO_BROWSER_PROFILE` / `JUSO_TIMEOUT`. Per-client snippets live in `mcp-server/README.md`, which is the canonical MCP setup guide.

It is just another bridge client. Every `tools/call` runs one short-lived bridge cycle — spawn Chromium, open `bridge.html` with the claim fragment, wait for the worker to claim and complete — independent of any previous call. The bridge protocol, worker sender-trust checks, loopback-only binding, two-layer opt-in gating, and the "keys never leave the worker" guarantee are all unchanged; the server only relays the reply.

It shares the bridge-client core with the CLI skill through **`juso_bridge`, a build-time single source**: the same generator (`scripts/gen_skills.py`) vendors `public/agent-skill/scripts/juso_bridge.py` byte-identically into the skill, the prod/dev published skill dirs, and `mcp-server/juso_search/`, and a drift test locks all four copies equal — the same single-source-template-and-drift-lock discipline as the skill distribution above, extended to the MCP package.

## Why This Matters

This pattern separates four concerns that should not share one trust boundary:

- the Agent gets a normal, short-lived CLI process;
- loopback authentication grants one narrow action rather than a persistent local API;
- stored provider keys are never exposed to the Skill, bridge page, content script, URL output, or Agent context; only the worker reads them and sends authentication to fixed provider endpoints;
- conventional engines use a real rendered browser tab while provider APIs continue using worker network transports.

The strict action and reply schemas also prevent a valid response from one action or invocation being accepted for another.

## When to Apply

- A browser extension owns local secrets, browser permissions, profile state, or rendered DOM that a local Agent needs for one action.
- Installing and maintaining a native messaging host or persistent daemon would be disproportionate.
- Chrome being installed, running when invoked, and having the extension enabled in the selected profile is acceptable.
- The action can finish within a bounded request lifetime.

Do not use this pattern for a long-lived multi-client local service, CAPTCHA bypass, arbitrary page scraping, or workloads requiring strong protection from another malicious process running as the same OS user. Those cases need a managed daemon, OS IPC controls, or Native Messaging.

A **stdio MCP server is compatible** with this pattern: the client spawns one server process **per session** and tears it down when done, and each capability call is still a single short-lived bridge cycle. It is **not** a long-lived multi-client daemon serving many simultaneous clients, so it does not cross the managed-daemon / Native Messaging threshold above. One caveat: a cancelled in-flight stdio tool call does not kill the worker thread running the bridge cycle — the server needs the cooperative-cancellation pattern (`CancelBridgeMiddleware` bridging MCP cancel notifications to a per-request `threading.Event` consumed by the bridge call); see `mcp-server-cancellation-robustness-hardening.md`.

When the bridge does expose a scraping-adjacent capability like engine-search, that capability must ship off by default behind an explicit opt-in — a default-on silent page-loading capability will be read as undeclared scraping by Chrome Web Store review (see `default-off-capability-gating-for-cws-compliance.md`).

## Examples

```bash
python scripts/juso_search.py list-providers
python scripts/juso_search.py list-engines
python scripts/juso_search.py search "latest AI research" --provider tavily
python scripts/juso_search.py engine-search "latest AI research" --engine google --max-results 10
```

The implementation is guarded by:

- `tests/agent-bridge.test.ts` and `tests/scripts/test_juso_search.py` for both sides of claim/complete;
- `tests/agent-bridge-gating.test.ts` for the default-off total and sub-switch gates;
- `tests/engine-search.test.ts` for temporary-tab orchestration, races, cancellation, validation, and cleanup;
- `tests/engine-extractors.test.ts` plus minimal fixtures for natural-result extraction, special-card exclusion, URL decoding, deduplication, and page states;
- `tests/http.test.ts` and `tests/mcp-client.test.ts` for abort propagation;
- manual inspection of the generated manifest after build to ensure the bridge remains loopback-only and engine extraction remains limited to approved engine hosts.

The verified checks included the full Vitest suite, Python bridge tests, `npm run typecheck`, `npm run lint`, and `npm run build`. This is not a substitute for a real-browser smoke test using an installed extension, configured provider keys, and live Google/Bing/Baidu pages.

## Related

- `docs/solutions/architecture-patterns/standardized-provider-engine-adapter-layers.md`
- `docs/solutions/architecture-patterns/standardized-provider-engine-adapter-layers.md`
- `docs/solutions/architecture-patterns/engine-capability-is-per-registry-not-per-id-union.md` — why only the extraction-capable engine subset is exposed to the Agent
- `docs/solutions/architecture-patterns/skill-mcp-vocabulary-decoupling.md` — provider/engine vocabulary is discovered at runtime via `list-providers`/`list-engines`, not mirrored in the skill or MCP server; `/v1/abort` on claim-side rejection
- `docs/solutions/architecture-patterns/google-bing-serp-scope-minimization.md`
- `docs/solutions/runtime-errors/serp-to-extension-page-blocked-by-client.md`
- `docs/solutions/logic-errors/engine-search-orchestration-errors-and-baidu-url-extraction.md` — orchestration vs page-state errors; Baidu local URL chain
- `docs/solutions/logic-errors/google-serp-extractor-nested-wrapper.md` — Google organic extraction under nested wrappers
- `docs/solutions/ui-bugs/bridge-page-auto-close-after-claim.md` — fire-and-forget bridge tab close
- `docs/solutions/runtime-errors/service-worker-fetch-illegal-invocation.md` — SW `fetch` this-binding vs SERP tab timeout
- `docs/solutions/architecture-patterns/default-off-capability-gating-for-cws-compliance.md` — why both capability switches must ship off by default for Chrome Web Store compliance
- `skills/juso-search/SKILL.md`
- `lib/agent-bridge.ts`
- `lib/engine-search.ts`
- `lib/engines/extractors/`
