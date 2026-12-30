# intent-interpreter-universal

A zero-dependency `UserPromptSubmit` hook that turns a plain-language request into a structured **intent brief** and hands it to your coding agent as extra context. Works with any **OpenAI-compatible** chat endpoint and any client that accepts the `UserPromptSubmit` hook contract.

Your original message is **never modified** — the brief is only appended as `additionalContext`, and it explicitly says the original request is authoritative.

## What the brief contains

- `kind` — answer / explain / review / write / edit / build / run / research / plan / other / unclear
- `intent` — one paragraph describing the outcome you want
- `explicit` — requirements you actually stated
- `inferred` — reasonable interpretations, marked as inference
- `unknowns` — genuinely missing information (never invented)
- `acceptance` — concrete checks or deliverables
- `ambiguities` — underspecified or ambiguous points

## Quick start

```bash
npx intent-interpreter-universal install \
  --target claude \
  --base https://api.deepseek.com/v1 \
  --model deepseek-chat \
  --key sk-...
```

Other targets: `codex`, `gemini`, `cursor`, `opencode`, or `all` (comma-separate multiple). Restart the client (or open a new session) afterwards.

If the npm package is not reachable yet, install the release tarball instead:

```bash
npm install -g https://github.com/zexuanl070-del/dsh-intent-interpreter/releases/download/v0.3.0/intent-interpreter-universal-0.3.0.tgz
intent-interpreter install --target claude --base https://api.deepseek.com/v1 --model deepseek-chat --key sk-...
```

Or download `intent-interpreter-universal-0.3.0.tgz` from the release page and run
`npm install -g ./intent-interpreter-universal-0.3.0.tgz` (useful when GitHub downloads are slow).

- `--print` previews every write without touching disk.
- `--timeout <ms>` sets the auxiliary call timeout (default 20000).
- Re-running merges into existing settings and never deletes other hooks or keys.
- The hook core is copied to `~/.intent-interpreter/runtime/` and the client hook command points there, so the install keeps working even after the npx cache is evicted.
- Config is stored at `~/.intent-interpreter.json` with mode `0600` (re-running without `--key` keeps the stored key).

## Platform status

| Client | What the installer does | Verified here |
| --- | --- | --- |
| Claude Code | merges a `UserPromptSubmit` command hook into `~/.claude/settings.json` | hook is discovered and executed is **not** tested against a live Claude Code session |
| Codex CLI | writes `~/.codex/hooks.json` (or `$CODEX_HOME/hooks.json`) | `codex app-server hooks/list` discovers it; **also needs** `[features].hooks = true` in `config.toml` and hook trust approval (TUI `/hooks` → Trust). `--dangerously-bypass-hook-trust` did not bypass it in testing |
| Gemini CLI | merges the same hook shape into `~/.gemini/settings.json` | not tested against a live Gemini CLI session |
| Cursor | merges into `~/.cursor/hooks.json` | not tested against a live Cursor session; the hook contract may differ by version |
| OpenCode | writes a small plugin entry under `~/.config/opencode/plugins/` | not tested against a live OpenCode session; the plugin API may differ by version |

Tested here (Node 22, isolated temporary HOME, local mock OpenAI-compatible server, **no real model quota used**):

- 15 automated tests: URL normalization and strict JSON validation, HTTP error / malformed JSON / timeout silent fallback, small-talk skip, hook stdin→stdout contract, installer preview/merge/idempotency/`CODEX_HOME`/config merge.
- `npm pack` → tarball installed into an isolated prefix → CLI install performed into a sandboxed HOME only.

Not tested here: end-to-end injection in live Claude Code / Codex / Gemini / Cursor / OpenCode sessions after granting hook trust.

## Without hooks

```bash
npx intent-interpreter-universal brief "help me organize my desktop by type"
```

Prints a brief to stdout for pasting into any chat. It reads the same config file
or `INTENT_*` environment variables as the hook.

## Configuration

Environment variables take precedence over the config file:

| Variable | Meaning |
| --- | --- |
| `INTENT_API_BASE` | OpenAI-compatible base URL, e.g. `https://api.deepseek.com/v1` |
| `INTENT_API_KEY` | bearer key (not needed for local Ollama/LM Studio) |
| `INTENT_MODEL` | model name |
| `INTENT_TIMEOUT_MS` | request timeout, 1000–120000 ms |
| `INTENT_DISABLED=1` | turn the hook off without uninstalling |
| `INTENT_DEBUG=1` | print failure reasons to stderr |
| `INTENT_CONFIG` | override `~/.intent-interpreter.json` path |
| `INTENT_HOME` | override `~/.intent-interpreter` runtime/config home |

Config file shape (mode `0600`):

```json
{ "apiBase": "https://api.deepseek.com/v1", "model": "deepseek-chat", "apiKey": "sk-...", "timeoutMs": 20000 }
```

## Safety and fallback

- Original prompt is never rewritten; the brief is additive and labelled advisory.
- Unconfigured / network failure / timeout / invalid JSON / HTTP error → exit 0 and print **nothing**; a broken interpreter never blocks your turn.
- Small talk ("hi", "thanks") and the explicit opt-out "不用翻译" skip the extra model call.
- Every interpretation is one extra model call and **consumes extra tokens** on the endpoint you configure.

## Privacy

Your prompt text is sent only to the OpenAI-compatible endpoint you configure. The tool has no telemetry, no logging, no other network calls, and no dependencies. The API key lives only in your local config file or environment.

## License

MIT
