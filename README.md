# dsh-intent-interpreter

Turn plain-language requests into reviewable structured briefs in DeepSeek Harness, preserving the original message.

## What it is

A DSH plugin that, for each direct human message, optionally asks a model to produce a structured "intent brief" (task kind, intent, explicit vs inferred requirements, unknowns, acceptance criteria, ambiguities) and appends it right after the original message. The original message is never changed.

## Install

Add the bundle directory through **Plugins** → **Add plugin**, or install from source. The bundle declares `engines.dsh: ^0.4.0-rc.1`.

### Install from the custom plugin index (no npm needed)

The DSH plugin is not published to npm yet. In DSH, open **Plugins**, enable **Custom plugin indexes** under Experimental plugins, then **Discover** → **Add index source** and paste:

```text
https://cdn.jsdelivr.net/gh/zexuanl070-del/dsh-intent-interpreter@main/market/index.json
```

GitHub raw also serves the same file (`https://raw.githubusercontent.com/zexuanl070-del/dsh-intent-interpreter/main/market/index.json`) if jsDelivr is not reachable. Install **Intent Interpreter** from the list; the index pins the v0.3.0 git commit. The index file passes the official `@deepseek-ai/dsh-plugin-market-index` format-1 parser and yields the install spec `git+https://github.com/zexuanl070-del/dsh-intent-interpreter.git#93e59af9ec94dadc03b80c504589da97a94c43d0`. This route has not been installed into a live DSH profile by this repository. Details: [`market/README.md`](market/README.md).

## Configure

In the plugin's settings section, enable interpretation and optionally choose an auxiliary provider/model. Leave both model fields empty to reuse the session's current model.

## Safety

- Originals, attachments and tools are untouched.
- The auxiliary call has no tools and receives attachment metadata, never bytes.
- Invalid or tool-calling model output, timeouts and provider failures fall back without affecting the turn.
- Every interpretation is an extra model call that consumes additional tokens.

## Verification

See `CHANGELOG.md` for the tested scope. Host behavior is verified against the real `@deepseek-ai/dsh-agent-loop` 0.4.0-rc.1 in an isolated in-memory harness with a stub model; the plugin is not installed into a live profile by this repository.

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
# print a brief without installing a hook:
intent-interpreter brief "help me organize my desktop by type"
```

If fetching from GitHub fails on your network, download `intent-interpreter-universal-0.3.0.tgz` from the [release page](https://github.com/zexuanl070-del/dsh-intent-interpreter/releases/tag/v0.3.0) and install the local file: `npm install -g ./intent-interpreter-universal-0.3.0.tgz`.

Once npm publishing is done, `npx intent-interpreter-universal install ...` is the shortest path. The installer copies the hook runtime into `~/.intent-interpreter/runtime/` so installs survive package-cache cleanup.

See [`universal/docs/README.md`](universal/docs/README.md) for platform-specific setup (including Codex's `[features].hooks = true` and hook trust step) and the verified/unverified matrix.

## License

MIT
