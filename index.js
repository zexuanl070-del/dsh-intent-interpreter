/**
 * Host half of dsh-intent-interpreter for DSH 0.4.0-rc.1.
 * Contracts checked read-only against installed dsh-llm, dsh-agent-loop,
 * dsh-session, dsh-session-projection, dsh-settings and dsh-config-editor.
 *
 * The plugin adds at most one advisory user-role message after each direct
 * human message, in the same pre-step admission. Originals, attachments,
 * tools, permissions and system prompt are not changed.
 */
import z from '@deepseek-ai/schemastery';
import { z as zod } from 'zod';
import {
  BRIEF_SOURCE, PROJECTION_KEY, LIMITS, shouldTranslate, isHumanMessage, originalText,
  describeAttachments, buildSystemPrompt, parseModelOutput, renderBriefMessage, renderFailureMessage,
} from './src/core.js';

export const name = 'intent-interpreter';
export const inject = ['llm', 'sessionProjections'];

export function makeConfigSchema(limit = LIMITS) {
  return z.object({
    enabled: z.boolean().default(true).volatile(),
    provider: z.string().default('').volatile(),
    model: z.string().default('').volatile(),
    timeoutMs: z.number().default(limit.timeoutMs).min(limit.minTimeoutMs).max(limit.maxTimeoutMs).step(1).volatile(),
    maxOutputTokens: z.number().default(limit.maxOutputTokens).min(limit.minMaxOutputTokens).max(limit.maxMaxOutputTokens).step(1).volatile(),
  });
}
export const Config = makeConfigSchema();

/** Live reader over Loader's volatile Config references. */
export function readConfig(cfg = {}) {
  const get = (key, fallback) => {
    const v = cfg[key];
    if (v !== undefined && typeof v?.get === 'function') return v.get();
    return v !== undefined ? v : fallback;
  };
  return {
    enabled: get('enabled', true) === true,
    provider: typeof get('provider', '') === 'string' ? get('provider', '') : '',
    model: typeof get('model', '') === 'string' ? get('model', '') : '',
    timeoutMs: Number(get('timeoutMs', LIMITS.timeoutMs)),
    maxOutputTokens: Number(get('maxOutputTokens', LIMITS.maxOutputTokens)),
  };
}

/** Choose a provider+model pair; both empty means follow this step's selected model. */
export function resolveRoute(stepSelection, config) {
  const provider = config.provider.trim();
  const model = config.model.trim();
  if (Boolean(provider) !== Boolean(model)) return { kind: 'invalid-route' };
  if (provider && model) return { kind: 'ok', provider, model };
  if (typeof stepSelection?.provider === 'string' && stepSelection.provider && typeof stepSelection?.model === 'string' && stepSelection.model) {
    return { kind: 'ok', provider: stepSelection.provider, model: stepSelection.model };
  }
  return { kind: 'no-model' };
}

/** Host projection: the latest per-message result plus two counters, all persisted as a plugin unit. */
export function makeProjectionDefinition() {
  const briefSchema = zod.object({
    kind: zod.string(), intent: zod.string(), explicit: zod.array(zod.string()), inferred: zod.array(zod.string()),
    unknowns: zod.array(zod.string()), acceptance: zod.array(zod.string()), ambiguities: zod.array(zod.string()),
  }).strict();
  const stateSchema = zod.object({
    latest: zod.union([
      zod.object({ status: zod.literal('ok'), brief: briefSchema, route: zod.string() }).strict(),
      zod.object({ status: zod.literal('fallback'), route: zod.string(), reason: zod.string() }).strict(),
      zod.object({ status: zod.literal('skipped'), reason: zod.string() }).strict(),
    ]),
    okCount: zod.number().int().nonnegative(),
    fallbackCount: zod.number().int().nonnegative(),
  }).strict();
  return {
    key: PROJECTION_KEY,
    stateVersion: 1,
    stateSchema,
    init: () => ({ latest: { status: 'skipped', reason: 'no-message' }, okCount: 0, fallbackCount: 0 }),
    apply: (state, event) => applyProjectionEvent(state, event),
    wire: { viewSchema: stateSchema, view: state => state, summary: false },
  };
}

/** Pure fold of plugin-sourced records. Returns the identical state for unrelated events. */
export function applyProjectionEvent(state, event) {
  if (event?.type !== 'user/message' || event.data?.source?.kind !== BRIEF_SOURCE) return state;
  const source = event.data.source;
  if (source.status === 'ok') {
    return {
      latest: { status: 'ok', route: source.route, brief: {
        kind: source.brief?.kind ?? '', intent: source.brief?.intent ?? '',
        explicit: source.brief?.explicit ?? [], inferred: source.brief?.inferred ?? [],
        unknowns: source.brief?.unknowns ?? [], acceptance: source.brief?.acceptance ?? [],
        ambiguities: source.brief?.ambiguities ?? [],
      } },
      okCount: state.okCount + 1, fallbackCount: state.fallbackCount,
    };
  }
  if (source.status === 'fallback') {
    return {
      latest: { status: 'fallback', route: typeof source.route === 'string' ? source.route : '', reason: typeof source.reason === 'string' ? source.reason : 'unavailable' },
      okCount: state.okCount, fallbackCount: state.fallbackCount + 1,
    };
  }
  if (source.status === 'skipped') {
    return { latest: { status: 'skipped', reason: typeof source.reason === 'string' ? source.reason : 'skipped' }, okCount: state.okCount, fallbackCount: state.fallbackCount };
  }
  return state;
}

export function buildBriefInput(message) {
  const attachments = describeAttachments(message.content);
  return JSON.stringify({ request: originalText(message), ...(attachments ? { attachments } : {}) });
}

/** Minimal accumulator over the host's StreamChunk protocol. Only text is accepted as an answer. */
export function collectResponse(chunks) {
  let finish = null;
  let toolUsed = false;
  let nonText = false;
  const texts = new Map();
  const deltas = new Map();
  for (const chunk of chunks) {
    if (chunk?.type === 'block-start' && chunk.blockType && chunk.blockType !== 'text' && chunk.blockType !== 'reasoning') nonText = true;
    else if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') deltas.set(chunk.index, (deltas.get(chunk.index) ?? '') + chunk.text);
    else if (chunk?.type === 'block-end') {
      const block = chunk.block;
      if (block?.type === 'text') texts.set(chunk.index, block.text);
      else if (block?.type !== 'reasoning') nonText = true;
    } else if (chunk?.type === 'tool-call-delta') toolUsed = true;
    else if (chunk?.type === 'finish') finish = chunk.reason ?? null;
  }
  if (finish === null) return { kind: 'fallback', reason: 'The interpretation model ended without a finish status.' };
  if (finish.kind === 'max-tokens') return { kind: 'fallback', reason: 'Interpretation was cut off by the output limit.' };
  if (finish.kind === 'tool-calls' || toolUsed) return { kind: 'fallback', reason: 'The model tried to use tools instead of returning a brief.' };
  if (finish.kind !== 'stop') {
    const code = finish.failure?.code ? ` (${String(finish.failure.code).slice(0, 48)})` : '';
    return { kind: 'fallback', reason: `The interpretation model failed${code}.` };
  }
  if (nonText) return { kind: 'fallback', reason: 'The model returned non-text content.' };
  const indexes = new Set([...texts.keys(), ...deltas.keys()]);
  const raw = [...indexes].sort((a, b) => a - b).map(index => texts.has(index) ? texts.get(index) : deltas.get(index)).join('');
  const parsed = parseModelOutput(raw);
  return parsed.ok ? { kind: 'ok', brief: parsed.brief } : { kind: 'fallback', reason: parsed.error };
}

function failureReason(error) {
  if (error?.name === 'AbortError') return 'Interpretation was cancelled.';
  const rawCode = error?.code ?? error?.failure?.code;
  const code = typeof rawCode === 'string' && /^[A-Z][A-Z0-9_]{1,47}$/.test(rawCode) ? ` (${rawCode})` : '';
  return `The interpretation request failed${code}.`;
}

/**
 * Run one auxiliary interpretation using the host's own provider route.
 * Provider failures are returned as fallback outcomes; caller cancellation is
 * rethrown so no brief is generated for an aborted step.
 */
export async function interpretMessage({ agent, message, selection, config, llm, signal, timeoutMs = config.timeoutMs, streamFactory }) {
  if (!isHumanMessage(message)) return { kind: 'skipped', reason: 'not-human' };
  const text = originalText(message);
  if (text.trim().length === 0) return { kind: 'skipped', reason: 'no-text' };
  const skip = shouldTranslate(text);
  if (skip !== null) return { kind: 'skipped', reason: skip };
  if (text.length > LIMITS.maxInputChars) return { kind: 'fallback', reason: `Request exceeds ${LIMITS.maxInputChars} characters.` };
  if (selection.kind !== 'ok') {
    return selection.kind === 'no-model'
      ? { kind: 'skipped', reason: 'no-model' }
      : { kind: 'fallback', reason: 'Interpretation provider and model must be set together or both left blank.' };
  }
  const route = `${selection.provider}/${selection.model}`;
  const deadline = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; deadline.abort(new Error('Interpretation timed out.')); }, timeoutMs);
  timer.unref?.();
  const forwardAbort = () => deadline.abort(signal.reason);
  signal?.addEventListener('abort', forwardAbort, { once: true });
  if (signal?.aborted) deadline.abort(signal.reason);
  const options = {
    provider: selection.provider, model: selection.model,
    messages: [{ role: 'user', content: [{ type: 'text', text: buildBriefInput(message) }] }],
    system: buildSystemPrompt(), maxTokens: config.maxOutputTokens, signal: deadline.signal, sessionId: agent.id,
  };
  try {
    const prepared = streamFactory === undefined
      ? await llm.prepareCall({ provider: selection.provider, model: selection.model, maxTokens: config.maxOutputTokens }, deadline.signal)
      : undefined;
    deadline.signal.throwIfAborted();
    const stream = streamFactory !== undefined ? streamFactory(options) : prepared.stream({ ...prepared.config, ...options });
    const chunks = [];
    for await (const chunk of stream) {
      deadline.signal.throwIfAborted();
      chunks.push(chunk);
    }
    deadline.signal.throwIfAborted();
    if (timedOut) return { kind: 'fallback', route, reason: 'Interpretation timed out.' };
    return { ...collectResponse(chunks), route };
  } catch (error) {
    if (timedOut) return { kind: 'fallback', route, reason: 'Interpretation timed out.' };
    if (signal?.aborted) throw error;
    return { kind: 'fallback', route, reason: failureReason(error) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

const noticeSummary = text => text.length <= 120 ? text : `${text.slice(0, 119)}…`;

/**
 * Build the new, plugin-sourced advisory message (never an edit of the original).
 * It is returned in pre-step's decision.messages and committed by the AgentLoop
 * immediately after the human message, with a fresh MessageId.
 */
export function makeBriefMessage(message, outcome) {
  const base = {
    role: 'user',
    source: { kind: BRIEF_SOURCE, originalMessageId: message.id, ...outcome },
  };
  if (outcome.kind === 'fallback') {
    return {
      ...base,
      content: [{ type: 'text', text: renderFailureMessage(outcome.reason) }],
      source: { kind: BRIEF_SOURCE, status: 'fallback', originalMessageId: message.id, route: outcome.route ?? '', reason: outcome.reason, form: 'notice', summary: '理解单未生成；原话已送达' },
    };
  }
  if (outcome.kind === 'skipped') {
    return {
      ...base,
      content: [{ type: 'text', text: `[Intent brief skipped]\nreason: ${outcome.reason}\nhow-to-use: The original user request above was delivered unchanged.` }],
      source: { kind: BRIEF_SOURCE, status: 'skipped', originalMessageId: message.id, reason: outcome.reason, form: 'notice', summary: '理解单已跳过；原话已送达' },
    };
  }
  const slash = outcome.route.indexOf('/');
  const provider = outcome.route.slice(0, slash);
  const model = outcome.route.slice(slash + 1);
  return {
    ...base,
    content: [{ type: 'text', text: renderBriefMessage(outcome.brief, { provider, model }) }],
    source: { kind: BRIEF_SOURCE, status: 'ok', originalMessageId: message.id, route: outcome.route, brief: outcome.brief, form: 'notice', summary: noticeSummary(outcome.brief.intent) },
  };
}

/**
 * Install Host behavior. The listener spreads the winning decision and only
 * appends its own message objects after each eligible human message. A failure
 * inside the plugin never rejects or rewrites the original step.
 */
export async function apply(ctx, rawConfig = {}) {
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)); });
  const projection = await ctx.sessionProjections.register(makeProjectionDefinition());
  ctx.effect(() => async () => { await projection.dispose?.(); }, 'intent-interpreter: projection');

  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next();
    if (decision.kind !== 'enter' || payload.signal.aborted) return decision;
    const cfg = readConfig(rawConfig);
    if (!cfg.enabled) return decision;
    const messages = decision.messages ?? payload.messages;
    const humans = new Set(messages.filter(isHumanMessage).map(message => message.id));
    if (humans.size === 0) return decision;
    const outcomes = new Map();
    try {
      for (const message of messages) {
        if (!humans.has(message.id) || payload.signal.aborted) continue;
        try {
          const route = resolveRoute(payload.modelSelection, cfg);
          const outcome = await interpretMessage({ agent: payload.agent, message, selection: route, config: cfg, llm: ctx.llm, signal: payload.signal });
          if (payload.signal.aborted) break;
          // No-model is silent; real failures are transparently reported after the original.
          if (outcome.kind === 'skipped' && (outcome.reason === 'no-model' || outcome.reason === 'small-talk' || outcome.reason === 'opt-out' || outcome.reason === 'no-text')) continue;
          outcomes.set(message.id, outcome);
        } catch (error) {
          if (payload.signal.aborted) return decision;
          ctx.logger?.warn?.('intent-interpreter: interpretation failed: ' + (error?.message ?? String(error)));
          outcomes.set(message.id, { kind: 'fallback', reason: failureReason(error), route: '' });
        }
      }
    } catch (error) {
      ctx.logger?.warn?.('intent-interpreter: ' + (error?.message ?? String(error)));
    }
    if (payload.signal.aborted) return decision;
    const out = [];
    for (const message of messages) {
      out.push(message);
      const outcome = outcomes.get(message.id);
      if (outcome !== undefined) out.push(makeBriefMessage(message, outcome));
    }
    return { ...decision, messages: out };
  });
}
