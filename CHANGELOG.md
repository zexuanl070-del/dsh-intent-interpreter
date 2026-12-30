# Changelog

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
