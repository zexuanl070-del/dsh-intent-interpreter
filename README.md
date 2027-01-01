# dsh-intent-interpreter

A prompt-optimizer and intent-brief plugin for DeepSeek Harness: rewrite your draft into a clearer prompt **before** you send it, and have each plain-language request accompanied by a reviewable structured brief — without ever changing your original message.

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。

## What it does

### 1. ✨ Optimize — a prompt optimizer in the composer

A compact **✨ Optimize** button sits next to the composer controls. Click it and your draft is rewritten into a clearer prompt, streamed into a panel with the model, elapsed time and token usage. You decide what happens next:

- **Replace draft** — writes the result into the composer (you still press Send yourself; nothing is auto-sent).
- **Edit the result** — the completed result is an editable text area; write-back re-checks fidelity after your edits.
- **Copy** — clipboard only.
- **Discard** — closes the panel and keeps your draft.
- **Undo** — appears in the composer dock after a replacement and restores your previous draft.

Five modes: **Auto** (text heuristics), **Concise**, **Structured** (goal / context / constraints / output format / acceptance), **Expand** (adds role, constraints, output format and an "assumptions to confirm" section), **Iterate** (applies your change note to the draft). Output language: follow the draft, Chinese, or English.

Safety rules that matter:

- The draft is sent to the model as **untrusted JSON data**; the system prompt is fixed and the call exposes **no tools**.
- The result is never written back silently. If you edit the draft while it streams, the plugin shows **Overwrite draft** instead of replacing automatically.
- Drafts containing `@` references cannot be replaced (that would drop the references) — copy only.
- A result that loses a `{{variable}}`, a fenced code block, a URL, or is empty/truncated is flagged and **not written back**.
- Closing the panel, switching session or changing the draft cancels the request. Nothing is stored or logged.

### 2. Intent brief

For each direct human message, optionally asks a model to produce a structured "intent brief" (task kind, intent, explicit vs inferred requirements, unknowns, acceptance criteria, ambiguities) and appends it right after the original message. The original message is never changed. The composer dock shows the latest status and expands into a card with every field.

## Install

Add the bundle directory through **Plugins** → **Add plugin**, or install from source. The bundle declares `engines.dsh: ^0.4.0-rc.1`.

To install the pinned DSH release (not the standalone CLI):

```bash
dsh plugin --profile web add https://github.com/zexuanl070-del/dsh-intent-interpreter/releases/download/v0.5.1/dsh-intent-interpreter-0.5.1.tgz
```

### Install from the custom plugin index (no npm needed)

The DSH plugin is not published to npm yet. In DSH, open **Plugins**, enable **Custom plugin indexes** under Experimental plugins, then **Discover** → **Add index source** and paste:

```text
https://raw.githubusercontent.com/zexuanl070-del/dsh-intent-interpreter/main/market/index.json
```

The pinned jsDelivr copy is `https://cdn.jsdelivr.net/gh/zexuanl070-del/dsh-intent-interpreter@5c80250/market/index.json` (the unpinned `@main` CDN URL may lag behind a push). Install **Prompt Optimizer / Intent Interpreter** from the list; the index pins the current v0.5.1 git commit. The index file passes the official `@deepseek-ai/dsh-plugin-market-index` format-1 parser. This route has not been installed into a live DSH profile by this repository. Details: [`market/README.md`](market/README.md).

## Configure

Settings → **Intent brief + prompt optimizer**:

- **Interpret plain-language messages** — on/off; provider and model pickers (leave both on "Follow the session model" to reuse the composer's model).
- **Prompt optimizer in the composer** — on/off; optimizer model picker; default output language.
- Each interpretation/optimization is one extra model call and consumes tokens.

The optimizer routes are `POST /api/intent-interpreter/optimize` (NDJSON event stream) and `GET /api/intent-interpreter/models`; both are exact `auth: "required"` host routes and are skipped on hosts without a web server.

## Safety

- Originals, attachments and tools are untouched. The optimizer never sends a message.
- Auxiliary calls expose no tools and receive only text (plus attachment names/sizes for briefs, never bytes).
- Invalid output, timeouts, provider failures, cancellation and tool-calling models fall back without affecting your turn; the optimizer reports the failure in its panel.
- Every interpretation/optimization is an additional model call that consumes tokens.

## Verification

Tested against the real `@deepseek-ai/dsh-agent-loop` 0.4.0-rc.2 in an isolated in-memory harness with a stub model, and the built browser bundle in real Chromium against an in-memory 0.4.0 contract fixture. 88 Node tests + 79 isolated browser checks + 16 universal tests pass (v0.5.1); the plugin is not installed into a live profile by this repository. See [`CHANGELOG.md`](CHANGELOG.md) for exact scope and known limits.

## Universal version (any AI CLI)

Not using DSH? The same intent-brief idea ships as a zero-dependency Node hook that works with **Claude Code, Codex CLI, Gemini CLI, Cursor, OpenCode** and any client following the `UserPromptSubmit` hook contract, calling any **OpenAI-compatible** chat endpoint.

```bash
node universal/install.cjs --target codex,claude --base https://api.deepseek.com/v1 --model deepseek-chat --key sk-...
```

### Standalone package

The universal version is also a self-contained npm package (`intent-interpreter-universal`, manifest in `universal/`). Until it is published to npm, install the [v0.3.0 release tarball](https://github.com/zexuanl070-del/dsh-intent-interpreter/releases/tag/v0.3.0):

```bash
npm install -g https://github.com/zexuanl070-del/dsh-intent-interpreter/releases/download/v0.3.0/intent-interpreter-universal-0.3.0.tgz
intent-interpreter install --target claude --base https://api.deepseek.com/v1 --model deepseek-chat --key sk-...
```

If fetching from GitHub fails on your network, download `intent-interpreter-universal-0.3.0.tgz` from the [release page](https://github.com/zexuanl070-del/dsh-intent-interpreter/releases/tag/v0.3.0) and install the local file: `npm install -g ./intent-interpreter-universal-0.3.0.tgz`.

Once npm publishing is done, `npx intent-interpreter-universal install ...` is the shortest path. The installer copies the hook runtime into `~/.intent-interpreter/runtime/` so installs survive package-cache cleanup.

See [`universal/docs/README.md`](universal/docs/README.md) for platform-specific setup (including Codex's `[features].hooks = true` and hook trust step) and the verified/unverified matrix.

## License

MIT
