# Changelog

## 0.1.0

- Initial release.
- Appends one advisory structured intent brief after each direct human message.
- Preserves original messages, ids, attachments and tools unchanged.
- Strict output validation with clean fallback on timeout, provider error, cancellation, malformed output, or tool calls.
- Optional auxiliary provider/model; empty fields follow the session's current model.
- Transparent "brief unavailable"/"skipped" notices instead of silent success.
- Verified against real `@deepseek-ai/dsh-agent-loop` 0.4.0-rc.1 in an isolated in-memory harness with a stub model (no live profile, no real model calls).
