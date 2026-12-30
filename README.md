# dsh-intent-interpreter

Turn plain-language requests into reviewable structured briefs in DeepSeek Harness, preserving the original message.

## What it is

A DSH plugin that, for each direct human message, optionally asks a model to produce a structured "intent brief" (task kind, intent, explicit vs inferred requirements, unknowns, acceptance criteria, ambiguities) and appends it right after the original message. The original message is never changed.

## Install

Add the bundle directory through **Plugins** → **Add plugin**, or install from source. The bundle declares `engines.dsh: ^0.4.0-rc.1`.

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

See [`universal/docs/README.md`](universal/docs/README.md) for platform-specific setup (including Codex's `[features].hooks = true` and hook trust step) and the verified/unverified matrix.

## License

MIT
