# Intent interpreter

Turns plain-language requests into a reviewable structured brief before the main agent answers, while always preserving the original message.

## What it does

For each direct human message, the plugin optionally sends a single interpretation request to an auxiliary model and appends one advisory brief right after the original message. The brief separates:

- **kind** — what type of task this is (answer, explain, review, write, edit, build, run, research, plan, other, unclear)
- **intent** — one short paragraph naming the desired outcome
- **explicit** — statements the user actually made
- **inferred** — reasonable readings that are not stated
- **unknowns** — genuinely missing information that could change the result
- **acceptance** — checks or deliverables the user would expect
- **ambiguities** — places the request is underspecified

The brief is advisory only. The original user request remains the authoritative instruction; if the brief and the original ever disagree, the agent follows the original.

## Safety and behavior

- The original message, its id, attachments and tools are never modified.
- The auxiliary call exposes **no tools** and receives only the message text plus attachment names/sizes, never attachment bytes.
- The request is framed as JSON data, and the model is instructed to treat it as untrusted and return only a single JSON object.
- Output is validated strictly: wrong fields, wrong types, unsupported kinds, overlong content or a model that tries to call a tool all fall back cleanly.
- On any failure — timeout, provider error, cancellation, malformed output — the original message proceeds unchanged and a transparent "brief unavailable" notice is appended.
- Each interpretation is an extra model call and consumes additional tokens.

## Configuration

- **Enabled** — turn interpretation on or off.
- **Provider / Model** — an optional auxiliary route. Leave both empty to reuse the session's current model.

No credentials are read or stored by this plugin. Configuration is saved through the host's own settings editor.
