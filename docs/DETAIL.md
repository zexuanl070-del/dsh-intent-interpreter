# Intent brief + prompt optimizer

Two independent features in one DSH plugin:

1. **Composer prompt optimizer** — rewrite the current draft into a clearer prompt before you send it.
2. **Intent brief** — append a reviewable structured reading of each human message without changing it.

## 1. Composer prompt optimizer

### What it does

A **✨ Optimize** button sits in the composer toolbar. Clicking it opens a panel (portalled to `document.body`, since DSH 0.4 made the composer a containing block) that streams a rewritten prompt:

- **Modes:** Auto (heuristics), Concise, Structured, Expand, Iterate (needs a change note).
- **Output language:** follow the draft, Chinese, or English.
- **Meta:** model route, elapsed time, token usage when the host reports it (never invented).
- **Actions:** Replace draft · Copy · Discard · Undo (after a replacement).
- Nothing is sent automatically; you press Send.

### Host routes

- `POST /api/intent-interpreter/optimize` — request JSON `{draft, mode, language, instruction?, provider?, model?}`; response `application/x-ndjson` with `meta`, `delta`, `usage`, then `done` or `error`. Validation failures answer JSON with 400/405/413/415; `NO_MODEL` answers 409, `INVALID_ROUTE` 400, `DISABLED` 403 — all before streaming.
- `GET /api/intent-interpreter/models` — `{ok, current, optimizer, groups:[{provider,name,models:[{id,name}]}]}`.

Both are registered as exact `auth: "required"` routes. DSH 0.4's WebServer authorizes the route and passes the admitted Peer; when a handler is invoked without a peer it falls back to `connection.requestRejection`, then `connection.admit()`. Without a web server the routes are skipped and briefs still work. Route resolution: optimizer config → request pick → session selection → host default → first listed model. A half-set provider/model pair is an error.

### Safety

- The draft is framed as untrusted JSON data inside a fixed system prompt; no tools are exposed; the draft and result are not stored or logged.
- Write-back uses `insertText(result, span)` with a whole-draft span `{ start: 0, end: draft.length, draftRev }` captured at click (`captureInsertion()` only returns the live caret/selection); a changed draft (revision or text) yields **Overwrite draft** instead of a silent replace. Drafts with `@` references can only be copied, including references captured when the request started.
- Fidelity check: results missing a `{{variable}}`, a fenced code block, or a URL from the draft are shown but not written back; empty, oversized, truncated or tool-calling results become errors.
- The completed result is editable before write-back; replacement re-runs the fidelity check on the edited text.
- Incomplete streams (no `done` event) and malformed NDJSON become errors: partial text stays copyable but cannot be written back. Cancel stops immediately and ignores late deltas.
- Cancellation on panel close/unmount or session switch; undo entries are scoped to the session that created them and expire after a 30-second window in the composer dock.

## 2. Intent brief

For each direct human message, optionally sends one interpretation request to an auxiliary model and appends one advisory brief right after the original message. Fields: `kind`, `intent`, `explicit`, `inferred`, `unknowns`, `acceptance`, `ambiguities`. The brief is advisory only: the original user request remains the authoritative instruction.

- Originals, ids, attachments and tools are never modified.
- The auxiliary call has no tools and receives only text plus attachment names/sizes, never bytes.
- Strict output validation; timeout, provider error, cancellation, malformed output or tool calls fall back cleanly and the original proceeds.
- The composer dock shows the latest status and expands into a card with every field and the ok/fallback counters.

## Configuration

Settings → **Intent brief + prompt optimizer**:

| Setting | Default | Meaning |
| --- | --- | --- |
| `enabled` | true | Interpret human messages |
| `provider` / `model` | empty | Brief model; both empty = follow the session model |
| `timeoutMs`, `maxOutputTokens` | 30000, 1600 | Brief call limits |
| `optimizeEnabled` | true | Show and allow the ✨ Optimize button |
| `optimizeProvider` / `optimizeModel` | empty | Optimizer model; both empty = follow the composer selection |
| `optimizeLanguage` | auto | Default output language: auto / zh / en |

Writes go through the host's `configForms` (revision CAS). No credentials are read or stored by this plugin.
