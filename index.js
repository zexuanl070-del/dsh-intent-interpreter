/**
 * Host half of dsh-intent-interpreter for DSH 0.4.0 (rc.1 / rc.2).
 * Contracts checked read-only against installed dsh-llm, dsh-agent-loop,
 * dsh-session, dsh-session-projection, dsh-settings, dsh-config-editor,
 * dsh-host-webserver and dsh-client-connection.
 *
 * Two independent features live here:
 *  1. Intent briefs — at most one advisory user-role message after each direct
 *     human message, in the same pre-step admission. Originals, attachments,
 *     tools, permissions and system prompt are not changed.
 *  2. Composer prompt optimizer routes — POST /api/intent-interpreter/optimize
 *     (NDJSON stream) and GET /api/intent-interpreter/models. They rewrite the
 *     user's draft only when the user clicks the button, never send a message,
 *     and never store the draft or result.
 */
import z from '@deepseek-ai/schemastery';
import { z as zod } from 'zod';
import {
  BRIEF_SOURCE, PROJECTION_KEY, LIMITS, shouldTranslate, isHumanMessage, originalText,
  describeAttachments, buildSystemPrompt, parseModelOutput, renderBriefMessage, renderFailureMessage,
} from './src/core.js';
import {
  OPTIMIZE_LIMITS, OPTIMIZE_LANGUAGES, normalizeOptimizeRequest, buildOptimizeMessages,
  classifyFinish, normalizeUsage, createNdjsonParser,
} from './src/optimize-core.js';

export const name = 'intent-interpreter';
export const inject = ['llm', 'sessionProjections'];

/** Exact host routes used by the composer optimizer panel. */
export const ROUTES = Object.freeze({
  optimize: '/api/intent-interpreter/optimize',
  models: '/api/intent-interpreter/models',
});

export function makeConfigSchema(limit = LIMITS) {
  return z.object({
    enabled: z.boolean().default(true).volatile(),
    provider: z.string().default('').volatile(),
    model: z.string().default('').volatile(),
    timeoutMs: z.number().default(limit.timeoutMs).min(limit.minTimeoutMs).max(limit.maxTimeoutMs).step(1).volatile(),
    maxOutputTokens: z.number().default(limit.maxOutputTokens).min(limit.minMaxOutputTokens).max(limit.maxMaxOutputTokens).step(1).volatile(),
    optimizeEnabled: z.boolean().default(true).volatile(),
    optimizeProvider: z.string().default('').volatile(),
    optimizeModel: z.string().default('').volatile(),
    optimizeLanguage: z.string().default('auto').volatile(),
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
    optimizeEnabled: get('optimizeEnabled', true) === true,
    optimizeProvider: typeof get('optimizeProvider', '') === 'string' ? get('optimizeProvider', '') : '',
    optimizeModel: typeof get('optimizeModel', '') === 'string' ? get('optimizeModel', '') : '',
    optimizeLanguage: OPTIMIZE_LANGUAGES.includes(get('optimizeLanguage', 'auto')) ? get('optimizeLanguage', 'auto') : 'auto',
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

  // Composer optimizer routes are optional: a deployment without a web server
  // (headless/CLI) still gets intent briefs and simply has no optimizer panel.
  try { registerOptimizeRoutes(ctx, rawConfig); }
  catch (error) { ctx.logger?.warn?.('intent-interpreter: optimizer routes unavailable: ' + (error?.message ?? String(error))); }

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

// ---------------------------------------------------------------------------
// Composer prompt optimizer: host-side routes
// ---------------------------------------------------------------------------

const OPTIMIZE_ERRORS = {
  NO_MODEL: '当前没有可用的模型。请先在设置里选择模型。',
  INVALID_ROUTE: '优化器的 provider 和 model 必须同时设置，或都留空。',
  DISABLED: '提示词优化已在设置里关闭。',
  ABORTED: '已取消。',
  TIMEOUT: '模型响应超时，未写回。',
  MODEL_ERROR: '模型调用失败。',
};

/** Normalize a provider/model pair from config or a request. */
function pairOf(provider, model) {
  const p = typeof provider === 'string' ? provider.trim() : '';
  const m = typeof model === 'string' ? model.trim() : '';
  if (Boolean(p) !== Boolean(m)) return { kind: 'invalid-route' };
  return p && m ? { kind: 'ok', provider: p, model: m } : { kind: 'empty' };
}

/**
 * Resolve the optimizer route in a fixed order with no client-supplied URLs:
 *  1. explicit optimizer config (optimizeProvider + optimizeModel)
 *  2. request provider/model (the user's pick in the panel)
 *  3. the session's current model selection, passed by the client
 *  4. the host's default model selection (`ctx.agentDefaultModel`)
 *  5. the first model of the first provider that lists one
 * A half-configured optimizer pair is an error, never silently ignored.
 * `listProviders`/`listModels` are injected so tests can use fakes.
 */
export async function resolveOptimizeRoute({ config, request, sessionSelection, defaultSelection, llm }) {
  if (config?.optimizeProvider || config?.optimizeModel) {
    const configured = pairOf(config.optimizeProvider, config.optimizeModel);
    if (configured.kind === 'invalid-route') return { kind: 'invalid-route' };
    if (configured.kind !== 'ok') return { kind: 'invalid-route' };
    return configured;
  }
  const picked = pairOf(request?.provider, request?.model);
  if (picked.kind === 'invalid-route') return { kind: 'invalid-route' };
  if (picked.kind === 'ok') return picked;
  const session = pairOf(sessionSelection?.provider, sessionSelection?.model);
  if (session.kind === 'ok') return session;
  const fallback = pairOf(defaultSelection?.provider, defaultSelection?.model);
  if (fallback.kind === 'ok') return fallback;
  if (!llm) return { kind: 'no-model' };
  let providers = [];
  try { providers = typeof llm.listProviders === 'function' ? await llm.listProviders() ?? [] : []; } catch { providers = []; }
  for (const provider of providers) {
    const id = typeof provider === 'string' ? provider : provider?.id;
    if (!id) continue;
    try {
      const models = typeof llm.listModels === 'function' ? await llm.listModels(id) ?? [] : [];
      const first = Array.isArray(models) ? models[0] : undefined;
      if (first?.id) return { kind: 'ok', provider: id, model: first.id };
    } catch { /* one provider failing to list must not hide the others */ }
  }
  return { kind: 'no-model' };
}

function jsonHeaders(extra = {}) {
  return { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra };
}

function sendJson(res, status, body) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, jsonHeaders());
  res.end(JSON.stringify(body));
}

/** Read a bounded JSON body from a node:http request. */
export async function readJsonBody(req, maxBytes = OPTIMIZE_LIMITS.maxRequestBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) return { ok: false, status: 413, code: 'BODY_TOO_LONG', message: '请求体过大。' };
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return { ok: false, status: 400, code: 'BAD_JSON', message: '请求体为空。' };
  try {
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, status: 400, code: 'BAD_JSON', message: '请求体必须是 JSON 对象。' };
    return { ok: true, body: parsed };
  } catch {
    return { ok: false, status: 400, code: 'BAD_JSON', message: '请求体不是合法 JSON。' };
  }
}

/**
 * Build the GET /models handler. Failures from one provider are skipped so a
 * single unavailable provider never empties the whole picker.
 */
export function createModelsHandler({ llm, defaultSelection, getConfig } = {}) {
  return async function modelsHandler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只支持 GET。' } });
      return;
    }
    const groups = [];
    let providers = [];
    try { providers = typeof llm?.listProviders === 'function' ? await llm.listProviders() ?? [] : []; } catch { providers = []; }
    for (const provider of providers) {
      const id = typeof provider === 'string' ? provider : provider?.id;
      if (!id) continue;
      try {
        const models = typeof llm?.listModels === 'function' ? await llm.listModels(id) ?? [] : [];
        groups.push({
          provider: id, name: typeof provider?.name === 'string' ? provider.name : id,
          models: (Array.isArray(models) ? models : []).filter(m => typeof m?.id === 'string').map(m => ({ id: m.id, name: typeof m.name === 'string' ? m.name : m.id })),
        });
      } catch { /* skip this provider */ }
    }
    let current = null;
    try {
      const cur = typeof defaultSelection === 'function' ? defaultSelection() : defaultSelection;
      if (cur && typeof cur.provider === 'string' && typeof cur.model === 'string') current = { provider: cur.provider, model: cur.model };
    } catch { current = null; }
    const cfg = getConfig?.();
    sendJson(res, 200, {
      ok: true, current,
      optimizer: cfg ? { enabled: cfg.optimizeEnabled, provider: cfg.optimizeProvider, model: cfg.optimizeModel, language: cfg.optimizeLanguage } : null,
      groups,
    });
  };
}

/**
 * Build the POST /optimize handler: NDJSON event stream.
 *   {"type":"meta","route":"p/m","mode":"concise"}         first
 *   {"type":"delta","text":"..."}                         repeated
 *   {"type":"usage","usage":{...}}                        when reported
 *   {"type":"done","elapsedMs":123} | {"type":"error","code":"...","message":"..."}
 * Validation failures answer plain JSON with the proper status (400/405/413),
 * before any streaming headers are written.
 */
export function createOptimizeHandler({ llm, getConfig, getDefaultSelection, timeoutMs = OPTIMIZE_LIMITS.timeoutMs, minTimeoutMs = OPTIMIZE_LIMITS.minTimeoutMs } = {}) {
  return async function optimizeHandler(req, res) {
    if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只支持 POST。' } }); return; }
    const contentType = String(req.headers?.['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/json') { sendJson(res, 415, { ok: false, error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type 必须是 application/json。' } }); return; }
    const body = await readJsonBody(req);
    if (!body.ok) { sendJson(res, body.status, { ok: false, error: { code: body.code, message: body.message } }); return; }
    const cfg = getConfig?.() ?? {};
    if (cfg.optimizeEnabled === false) { sendJson(res, 403, { ok: false, error: { code: 'DISABLED', message: OPTIMIZE_ERRORS.DISABLED } }); return; }
    const normalized = normalizeOptimizeRequest(body.body);
    if (!normalized.ok) { sendJson(res, 400, { ok: false, error: normalized.error }); return; }
    const request = normalized.request;
    if (cfg.optimizeLanguage && request.language === 'auto' && cfg.optimizeLanguage !== 'auto') request.language = cfg.optimizeLanguage;
    const route = await resolveOptimizeRoute({
      config: cfg, request, sessionSelection: body.body.sessionSelection,
      defaultSelection: typeof getDefaultSelection === 'function' ? getDefaultSelection() : undefined, llm,
    });
    if (route.kind !== 'ok') {
      sendJson(res, route.kind === 'no-model' ? 409 : 400, { ok: false, error: { code: route.kind === 'no-model' ? 'NO_MODEL' : 'INVALID_ROUTE', message: route.kind === 'no-model' ? OPTIMIZE_ERRORS.NO_MODEL : OPTIMIZE_ERRORS.INVALID_ROUTE } });
      return;
    }
    const messages = buildOptimizeMessages(request, request.resolvedMode);
    const controller = new AbortController();
    let finished = false;
    const onClose = () => { if (!finished) controller.abort(); };
    res.on('close', onClose);
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    const send = event => {
      if (res.writableEnded || res.destroyed) return false;
      try { res.write(JSON.stringify(event) + '\n'); return true; } catch { return false; }
    };
    send({ type: 'meta', route: `${route.provider}/${route.model}`, mode: request.resolvedMode });
    const startedAt = Date.now();
    let raw = '';
    let usage = null;
    let finish = null;
    let failure = null;
    const timer = setTimeout(() => controller.abort(new Error('timeout')), Math.max(minTimeoutMs, Number(timeoutMs) || OPTIMIZE_LIMITS.timeoutMs));
    timer.unref?.();
    try {
      const requestOptions = {
        provider: route.provider, model: route.model,
        system: messages[0].content[0].text,
        messages: [{ role: 'user', content: [{ type: 'text', text: messages[1].content[0].text }] }],
        maxTokens: OPTIMIZE_LIMITS.maxOutputTokens,
        signal: controller.signal,
      };
      // Resolve the adapter generation and call defaults once, then dispatch
      // the prepared handle with the same controls. If preparation fails, the
      // failure is reported as a MODEL_ERROR instead of leaving an empty 200.
      const prepared = typeof llm.prepareCall === 'function'
        ? await llm.prepareCall({ provider: route.provider, model: route.model, maxTokens: OPTIMIZE_LIMITS.maxOutputTokens }, controller.signal)
        : undefined;
      const stream = prepared ? prepared.stream({ ...requestOptions, ...prepared.config }) : llm.stream(requestOptions);
      for await (const chunk of stream) {
        if (controller.signal.aborted) break;
        if (!chunk || typeof chunk !== 'object') continue;
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') { raw += chunk.text; send({ type: 'delta', text: chunk.text }); }
        else if (chunk.type === 'usage') { usage = normalizeUsage(chunk.usage) ?? usage; }
        else if (chunk.type === 'finish') { finish = chunk.reason ?? null; }
      }
    } catch (error) {
      failure = { code: controller.signal.aborted ? 'ABORTED' : 'MODEL_ERROR', message: controller.signal.aborted ? OPTIMIZE_ERRORS.ABORTED : (error?.message ? String(error.message).slice(0, 300) : OPTIMIZE_ERRORS.MODEL_ERROR) };
    } finally {
      clearTimeout(timer);
      res.removeListener?.('close', onClose);
    }
    finished = true;
    if (!failure) {
      if (controller.signal.aborted) {
        const timedOut = controller.signal.reason?.message === 'timeout';
        failure = { code: timedOut ? 'TIMEOUT' : 'ABORTED', message: timedOut ? OPTIMIZE_ERRORS.TIMEOUT : OPTIMIZE_ERRORS.ABORTED };
      } else {
        const bad = classifyFinish(finish);
        if (bad) failure = bad;
      }
    }
    if (failure) {
      send({ type: 'error', code: failure.code, message: failure.message });
    } else {
      if (usage) send({ type: 'usage', usage });
      send({ type: 'done', elapsedMs: Date.now() - startedAt });
    }
    if (!res.writableEnded) res.end();
  };
}

/**
 * Register the optimizer routes when this composition has a web server.
 * `auth: 'required'` is the WebServer's own gate; when a `connection` service is
 * present its `requestRejection` is applied too (same dual fence as other
 * community plugins for both browser and 0.2-era hosts).
 */
export function registerOptimizeRoutes(ctx, rawConfig) {
  const webServer = typeof ctx.get === 'function' ? ctx.get('webServer') : ctx.webServer;
  if (typeof webServer?.register !== 'function') return false;
  const getConfig = () => readConfig(rawConfig);
  const getDefaultSelection = () => {
    try { return ctx.get?.('agentDefaultModel')?.currentSelection?.() ?? undefined; } catch { return undefined; }
  };
  const guarded = handler => async (req, res, peer) => {
    try {
      // DSH 0.4 WebServer authorizes routes before calling the handler and
      // passes the admitted Peer. For older carriers, or a handler invoked
      // directly, keep the connection fence: prefer requestRejection, then
      // admit(), and add no extra check only when neither exists.
      const connection = typeof ctx.get === 'function' ? ctx.get('connection') : ctx.connection;
      let rejection;
      if (peer === undefined && typeof connection?.requestRejection === 'function') {
        rejection = await connection.requestRejection(req);
      } else if (peer === undefined && typeof connection?.admit === 'function') {
        const facts = { ...req, url: typeof req.url === 'string' ? `http://${req.headers?.host ?? '127.0.0.1'}${req.url}` : req.url };
        const admission = await connection.admit(facts);
        rejection = admission?.rejection;
      }
      if (rejection !== undefined) { res.statusCode = rejection; res.end(); return; }
      await handler(req, res);
    } catch (error) {
      ctx.logger?.warn?.('intent-interpreter: optimizer route failed: ' + (error?.message ?? String(error)));
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: { code: 'INTERNAL', message: '服务端错误。' } });
      else if (!res.writableEnded) res.end();
    }
  };
  const models = guarded(createModelsHandler({ llm: ctx.llm, getConfig, defaultSelection: () => getDefaultSelection() }));
  const optimize = guarded(createOptimizeHandler({ llm: ctx.llm, getConfig, getDefaultSelection }));
  const disposers = [
    webServer.register({ kind: 'exact', path: ROUTES.models, auth: 'required', handler: models }),
    webServer.register({ kind: 'exact', path: ROUTES.optimize, auth: 'required', handler: optimize }),
  ];
  ctx.effect(() => () => { for (const dispose of disposers) { try { dispose?.(); } catch { /* already gone */ } } }, 'intent-interpreter: optimizer routes');
  return true;
}
