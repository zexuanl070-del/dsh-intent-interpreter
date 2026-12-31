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

- `POST /api/intent-interpreter/optimize` — request JSON `{draft, mode, language, instruction?, provider?, model?}`; response `application/x-ndjson` with `meta`, `delta`, `usage`, then `done` or `error`. Validation failures answer JSON with 400/405/413/415; `NO_MODEL`/`INVALID_ROUTE`/`DISABLED` answer a JSON 200/403 error before streaming.
- `GET /api/intent-interpreter/models` — `{ok, current, optimizer, groups:[{provider,name,models:[{id,name}]}]}`.

Both are registered as exact `auth: "required"` routes; when the `connection` service exists its `requestRejection` is also applied. Without a web server the routes are skipped and briefs still work. Route resolution: optimizer config → request pick → session selection → host default → first listed model. A half-set provider/model pair is an error.

### Safety

- The draft is framed as untrusted JSON data inside a fixed system prompt; no tools are exposed; the draft and result are not stored or logged.
- Write-back uses `insertText(result, span)` with the draft revision captured at click; a changed draft yields **Overwrite draft** instead of a silent replace. Drafts with `@` references can only be copied.
- Fidelity check: results missing a `{{variable}}`, a fenced code block, or a URL from the draft are shown but not written back; empty, oversized, truncated or tool-calling results become errors.
- Cancellation on panel close/unmount; a 30-second undo window in the composer dock.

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
