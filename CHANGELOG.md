# Changelog

## 0.5.1 — 2026-01-02

### Performance

- **Fidelity validation is linear again**: `extractVariables` / `extractCodeBlocks` / `extractUrls` deduplicate with `Set` and `validateOptimizeResult` computes each side once instead of re-scanning the whole result per item. A draft with 800 `{{placeholders}}` dropped from **600 ms → <1 ms**.
- **NDJSON parser**: scans with a cursor instead of re-slicing the buffer per line (20k lines in one chunk: 16 ms → ~8–12 ms) and enforces `maxLineChars` (1 MB): an overlong line or unterminated buffer emits one `protocol-error` and is dropped, so a hostile/runaway stream cannot grow memory without bound.
- **Model catalog**: providers are now listed in **parallel** (`Promise.all`) instead of sequentially, sharing one 15 s TTL cache between `GET /api/intent-interpreter/models` and the optimizer route fallback. A failed catalog is never cached, so the settings picker can retry immediately.
- **Client renders**: the always-mounted **✨ Optimize** button and dock subscribe to narrow store/input slices, streaming deltas only re-render the result area, result rendering is `requestAnimationFrame`-coalesced, and the copy-feedback timer is cleared on unmount/close.

### Stability

- **Timeout vs cancel vs disconnect**: host timeout is now tracked explicitly; an adapter that rejects on abort yields `TIMEOUT`, a client disconnect yields `ABORTED`, and neither can be misreported as the other. Pre-header preparation timeout answers HTTP **504**, a failed pre-header preparation answers **502**, and a runaway stream stops at `maxResultChars` with `RESULT_TOO_LONG`.
- **Non-cooperative adapters** cannot hang the route: `prepareCall`, `iterator.next()`, stream writes (backpressure via `drain`) and iterator `return()` are all bounded by the abortable deadline; the intent-brief path no longer blocks the main turn when an adapter ignores abort and caps buffered output.
- **Request bodies**: an oversized `Content-Length` is rejected with 413 before reading; an oversized body is still drained so the client can read the 413 on a keep-alive connection.
- **URL fidelity false positives**: `extractUrls` now trims sentence punctuation and Markdown boundaries (`[doc](https://…)`, `**https://…**`, full-width brackets) while preserving balanced parentheses such as `https://en.wikipedia.org/wiki/Foo_(bar)`, so faithful rewrites are no longer flagged as "link lost".
- **Undo**: disabled (and its entry kept) outside the `plain` composer phase instead of silently doing nothing; cleared on use.
- **Model picker**: a failed catalog now shows a **Retry** button (en/zh) that refetches; the failure state no longer leaves the settings page without a recovery path.
- **Run ownership**: each optimize run owns a run token / reader cleanup; late chunks, late responses, session switches and panel unmounts cannot write stale text or leak the reader.

### Tests

- Node: **84** tests (core 14, optimize-core 22, routes 22, host 12, package 8, universal 16) — includes 16 new regression/performance tests: Markdown URL boundaries, 800-variable and large-draft timing guards, overlong NDJSON lines, timeout-vs-abort classification, 413 precheck, runaway stream cutoff, parallel catalog + TTL cache, failed-catalog retry, parked-adapter fallback, and two human messages in one pre-step.
- UI: **79** isolated Chromium checks (was 66): 200-delta streaming does not re-render the button per chunk, one animation frame coalesces 201 deltas into one publish, split UTF-8 is preserved across chunks, cancel clears the preview/reader/lock while keeping partial output copy-only, an oversized result stops and cannot be written back, undo is disabled outside `plain` and still restores afterwards, and a failed model catalog shows Retry then recovers.
- Not validated by installing into a live DSH profile; no public user bug reports were available on any channel, so all fixes come from internal audit and real-HTTP probes (documented in the final report).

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
