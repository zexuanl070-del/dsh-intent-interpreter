# Changelog

## 0.5.1 — 2027-01-02

### Performance

- **Fidelity validation**: `Set` deduplicates findings in input order, and the result is scanned once for placeholders when needed. In a same-machine Node 22 A/B on a 20,500-character result with 500 placeholders, median/p95 improved from 135.859/145.163 ms to 0.157/0.217 ms (synthetic; not model latency).
- **NDJSON parser**: scans with a cursor instead of re-slicing the buffer per line and limits each line and the retained unterminated buffer to 1,000,000 characters. The panel rejects malformed streams without write-back.
- **Model catalog**: providers are now listed in **parallel** (`Promise.all`) instead of sequentially, sharing one 15 s TTL cache between `GET /api/intent-interpreter/models` and the optimizer route fallback. A failed catalog is never cached, so the settings picker can retry immediately.
- **Client renders**: the **✨ Optimize** button and undo dock subscribe to selected state. Stream previews publish at most once per animation frame, with terminal results committed independently. A Chromium A/B with 200 deltas reduced preview publications from 200 to 1 without changing the resulting text; first paint can wait for a frame.

### Stability

- **Timeout and disconnect**: the optimizer answers HTTP **504** before streaming or one NDJSON `TIMEOUT` after streaming starts. A disconnected client receives no further writes; ordinary preparation failures still emit NDJSON `MODEL_ERROR`, and oversized output stops at 24,000 characters with `RESULT_TOO_LONG`.
- **Non-cooperative adapters**: the deadline bounds waits for discovery, preparation, iterator reads and HTTP drain. Iterator cleanup is best effort and not awaited. Intent brief timeouts yield one fallback without waiting for a parked adapter; caller cancellation does not append a brief.
- **Request bodies**: an oversized `Content-Length` is rejected with 413 before reading; an oversized body is still drained so the client can read the 413 on a keep-alive connection.
- **URL fidelity false positives**: `extractUrls` now trims sentence punctuation and Markdown boundaries (`[doc](https://…)`, `**https://…**`, full-width brackets) while preserving balanced parentheses such as `https://en.wikipedia.org/wiki/Foo_(bar)`, so faithful rewrites are no longer flagged as "link lost".
- **Undo**: disabled (and its entry kept) outside the `plain` composer phase instead of silently doing nothing; cleared on use.
- **Model picker**: a failed catalog now shows a **Retry** button (en/zh) that refetches; the failure state no longer leaves the settings page without a recovery path.
- **Run ownership**: each optimize run owns a run token / reader cleanup; late chunks, late responses, session switches and panel unmounts cannot write stale text or leak the reader.
- **Install docs**: the self-hosted index now keeps the 0.5.0 and 0.4.0 entries alongside 0.5.1; the advertised URL is GitHub raw or the commit-pinned jsDelivr copy, because the unpinned jsDelivr `@main` URL still served an older cached index after the release push.

### Tests

- Node: **88** tests, plus **16** standalone CLI tests. Regressions include stalled discovery/preparation/reads, HTTP backpressure, cancellation without a brief, exact output length boundaries, and draft fidelity.
- UI: **79** isolated Chromium checks (was 66): 200-delta streaming does not re-render the button per chunk, one animation frame coalesces 201 deltas into one publish, split UTF-8 is preserved across chunks, cancel clears the preview/reader/lock while keeping partial output copy-only, an oversized result stops and cannot be written back, undo is disabled outside `plain` and still restores afterwards, and a failed model catalog shows Retry then recovers.
- Not installed into a live DSH profile. No end-user bugs were found in the public sources checked; these fixes came from internal reproduction and audit.

## 0.5.0 — 2026-12-31

### Fixed — real DSH 0.4.0-rc.2 contract bugs

- **Whole-draft replacement**: `captureInsertion()` returns the live caret/selection, not the whole draft. Replace now builds `{ start: 0, end: draft.length, draftRev }` so `insertText()` replaces the complete prompt instead of inserting at the caret or duplicating text. Draft changes are detected by revision OR text difference; captured `@` references keep replacement blocked even if the live occurrence list later changes. Quoted blocks and a command chip are atomic editor nodes with different detect/clipboard coordinates, so they are also copy-only.
- **Intent brief dock**: `normalizeDockState` now reads the real Host projection shape `latest.brief.{kind,intent,explicit,inferred,unknowns,acceptance,ambiguities}` while keeping compatibility with the older flat fixture shape.
- **Session model routing**: the optimizer reads `useProjection('modelSelection')` (`next ?? lastUsed`) instead of the non-existent `input.model`, so "Follow the session model" sends the model actually chosen in the composer.
- **Real settings form**: Settings reads the full `ConfigFormSnapshot` (`status`, `writable`, `revision`, `value`) and only edits when ready; read-only forms explain why and disable Save. Half-set provider/model pairs are blocked before a host write; configured models absent from the catalog remain selectable instead of being silently cleared. Dirty edits are not overwritten by unrelated snapshots.
- **Stream and cancellation states**: a response that ends without `done`, or contains malformed NDJSON, is reported as an error with partial text copyable but never writable back. Cancel now stops immediately (invalidates the in-flight reader before aborting), shows "Stopped", and ignores late deltas. Switching sessions cancels the request and closes the panel; undo entries are scoped to the session that created them.
- **Editable results**: completed results can be edited before write-back, and replacement re-runs the fidelity check (variables, fenced code blocks, URLs) on the edited text. Overwrite validates against the current draft it would discard, not the older draft the request started from. Copy failure is visible; clipboard fallback is attempted when the async clipboard rejects.
- **Host route correctness**: optimizer calls use `llm.prepareCall({ provider, model, maxTokens }, signal)` when available and merge the prepared config before `stream()`, reporting preparation failures as `MODEL_ERROR` events. `NO_MODEL` now answers HTTP 409 (not a JSON body with status 200); `INVALID_ROUTE` answers 400. Routes accept DSH 0.4's already-admitted `peer` argument and otherwise fall back to `connection.requestRejection` then `connection.admit()`.
- **Usage and timing**: token usage preserves `cacheReadTokens`, `cacheWriteTokens` and `reasoningTokens` from real `TokenUsage` and derives a total from disjoint parts when the provider omits `totalTokens`; elapsed time shows one decimal below 10 s.

### Tests

- 68 Node tests + 66 isolated Chromium checks + 16 universal tests pass. Browser fixtures now mirror real DSH contracts (caret `captureInsertion`, whole-span `insertText`, nested projection, subscription-shaped `useProjection('modelSelection')`, snapshot-shaped settings form) instead of simplified stand-ins. Not validated by installing into a live DSH profile.

## 0.1.0

- Initial release.
- Appends one advisory structured intent brief after each direct human message.
- Preserves original messages, ids, attachments and tools unchanged.
- Strict output validation with clean fallback on timeout, provider error, cancellation, malformed output, or tool calls.
- Optional auxiliary provider/model; empty fields follow the session's current model.
- Transparent "brief unavailable"/"skipped" notices instead of silent success.
- Verified against real `@deepseek-ai/dsh-agent-loop` 0.4.0-rc.1 in an isolated in-memory harness with a stub model (no live profile, no real model calls).

## 0.2.0

- Add universal (cross-platform) version under `universal/`: zero-dependency Node hook that calls any OpenAI-compatible `/chat/completions` and works with Claude Code, Codex CLI, Gemini CLI, Cursor, OpenCode.
- `universal/install.cjs`: merges a UserPromptSubmit hook into existing client configs; supports `CODEX_HOME` / `INTENT_CONFIG` for isolated setups; `--print`/`--dry` never write.
- Verified in isolation with a local mock endpoint: 5 core tests + 4 hook tests (no real quota consumed); Codex `app-server hooks/list` discovers the hook.
- Documented real-world requirements: Codex needs `[features].hooks = true` and hook trust; other clients need their own hook trust confirmation.

## 0.3.0

- Standalone npm package manifest under `universal/` (`intent-interpreter-universal`): `npm pack` there; CLI provides `intent-interpreter install ...` and `intent-interpreter brief "..."`.
- Installer now copies the hook and core into `~/.intent-interpreter/runtime/` (override `INTENT_HOME`) and points client hook commands there, so installs made via `npx` survive npx cache eviction; reinstalling updates a stale command in place.
- Installer merges into an existing `~/.intent-interpreter.json` instead of overwriting it (keeps a stored `apiKey`/`timeoutMs`; still mode 0600).
- Universal tests now 16 (5 core + 4 hook + 7 installer/CLI), all isolated with a temporary HOME and local mock endpoint; verified `npm pack`, install into an isolated prefix, and `npx` from the local tarball.

## 0.4.0

### Added — composer prompt optimizer

- ✨ **Optimize** button in the composer (`conversation.input.right`): rewrites the current draft into a clearer prompt. The result panel (`conversation.input.overlay`, portalled to `document.body`) streams the rewrite, shows the model, elapsed time and token usage, and lets you **Replace draft / Copy / Discard** — it never auto-sends.
- Five modes: **Auto** (heuristic), **Concise**, **Structured**, **Expand**, **Iterate** (requires a change note). Output language: auto / Chinese / English.
- Safe write-back: replacement uses `insertText` with a captured draft span (`draftRev` checked). If the draft changes while the stream is running the plugin does not overwrite it; you get an explicit **Overwrite draft** choice. Drafts with `@` references can only be copied. Results that lose a `{{variable}}`, a fenced code block or a URL are flagged and never written back.
- **Undo** in the composer dock restores the pre-replacement draft (30-second window, or disappears once you edit).
- Host routes: `POST /api/intent-interpreter/optimize` (NDJSON stream: `meta` / `delta` / `usage` / `done` | `error`) and `GET /api/intent-interpreter/models`. Registered as exact `auth: "required"` routes with the `connection.requestRejection` fence when that service exists; absent web server → routes skipped, briefs unaffected. No tools exposed; draft and result are never stored or logged.
- Route resolution: optimizer config → request pick → session selection → default model → first listed model. A half-configured optimizer pair is an explicit error.
- Settings: two toggles, model pickers from the live catalog (free-text fallback when unavailable), default output language; writes go through `configForms` and its revision CAS. New config fields: `optimizeEnabled`, `optimizeProvider`, `optimizeModel`, `optimizeLanguage`.

### Improved — intent brief

- The composer dock is now expandable into a card showing every field (`explicit / inferred / unknowns / acceptance / ambiguities`, model route, counters).
- Behaviour of the brief itself is unchanged (advisory, original untouched, strict validation, silent fallback).

### Compatibility & fixes

- Verified against **real `@deepseek-ai/dsh-agent-loop` 0.4.0-rc.2** modules (in an isolated in-memory harness with a stub model; no profile is touched). `test/harness.mjs` now resolves the runtime from `DSH_RUNTIME_DIR`, `.work/dsh-runtime` (installed by `scripts/install-test-runtime.mjs`), or `DSH_INSTALL_DIR`.
- Fixed the settings save path to read the slot-injected top-level `saveSettings` prop (the old fixture masked this).
- `normalizeModelCatalog` accepts the host's `provider` field.
- Dark mode: settings and dock text now use the theme tokens explicitly.
- Test totals: 78 Node tests (core 14 + optimize-core 14 + routes 15 + host 11 + package 8 + universal 16) and 48 browser UI checks.

### Known limits

- Not yet verified inside a live Desktop session (the UI test runs the built bundle against an in-memory 0.4.0 contract fixture in real Chromium; the routes test uses a real `node:http` server and a stub `llm`).
- Auto mode uses simple text heuristics rather than a model call.
- The optimizer is one extra model call per click; nothing is sent until you press Send.
