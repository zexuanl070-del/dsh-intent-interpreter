import test from 'node:test';
import assert from 'node:assert/strict';
import * as plugin from '../index.js';
import { createHarness, createAgent } from './harness.mjs';

const brief = { kind: 'build', intent: '整理桌面', explicit: ['按类型'], inferred: [], unknowns: [], acceptance: ['归类'], ambiguities: [] };

test('appends one advisory brief after a human message, preserving order and originals', async () => {
  const h = await createHarness({ plugin, responder: () => JSON.stringify(brief), pluginConfig: { provider: 'test', model: 'fast' } });
  const handle = await createAgent(h);
  const a = handle.agent;
  a.followup({ role: 'user', id: 'user-1', content: [{ type: 'text', text: '帮我按类型整理桌面' }], source: { kind: 'user' } });
  await a.whenIdle();
  const events = a.session.snapshotEvents();
  const users = events.filter(e => e.type === 'user/message');
  assert.equal(users.length, 2);
  assert.equal(users[0].data.id, 'user-1');
  assert.equal(users[0].data.source.kind, 'user');
  assert.equal(users[0].data.content[0].text, '帮我按类型整理桌面');
  assert.equal(users[1].data.source.kind, 'intent-interpreter');
  assert.equal(users[1].data.source.status, 'ok');
  assert.equal(users[1].data.source.originalMessageId, 'user-1');
  assert.equal(users[1].data.source.brief.kind, 'build');
  assert.ok(users[1].data.content[0].text.includes('<<<intent-brief>>>'));
  // The main model still runs and sees both messages in order.
  assert.ok(h.adapter.calls.length >= 2);
  await handle.dispose(); await h.ctx.fiber.dispose();
});

test('a brief is not produced when disabled', async () => {
  const h = await createHarness({ plugin, responder: () => JSON.stringify(brief), pluginConfig: { provider: 'test', model: 'fast', enabled: false } });
  const handle = await createAgent(h);
  const a = handle.agent;
  a.followup({ role: 'user', id: 'u', content: [{ type: 'text', text: '帮我整理' }], source: { kind: 'user' } });
  await a.whenIdle();
  const users = a.session.snapshotEvents().filter(e => e.type === 'user/message');
  assert.equal(users.length, 1);
  assert.equal(h.adapter.calls.length, 1); // only the main model call
  await handle.dispose(); await h.ctx.fiber.dispose();
});

test('small talk is skipped without a second model call', async () => {
  const h = await createHarness({ plugin, responder: () => JSON.stringify(brief), pluginConfig: { provider: 'test', model: 'fast' } });
  const handle = await createAgent(h);
  const a = handle.agent;
  a.followup({ role: 'user', id: 'u', content: [{ type: 'text', text: '你好' }], source: { kind: 'user' } });
  await a.whenIdle();
  const users = a.session.snapshotEvents().filter(e => e.type === 'user/message');
  assert.equal(users.length, 1);
  assert.equal(h.adapter.calls.length, 1);
  await handle.dispose(); await h.ctx.fiber.dispose();
});

test('a malformed model output falls back without failing the turn', async () => {
  const h = await createHarness({ plugin, responder: () => 'not json', pluginConfig: { provider: 'test', model: 'fast' } });
  const handle = await createAgent(h);
  const a = handle.agent;
  a.followup({ role: 'user', id: 'u', content: [{ type: 'text', text: '帮我整理桌面' }], source: { kind: 'user' } });
  await a.whenIdle();
  const users = a.session.snapshotEvents().filter(e => e.type === 'user/message');
  assert.equal(users.length, 2);
  assert.equal(users[1].data.source.status, 'fallback');
  assert.ok(users[1].data.content[0].text.includes('unavailable'));
  // Main model still completed its turn.
  const assistants = a.session.snapshotEvents().filter(e => e.type === 'assistant/message');
  assert.equal(assistants.length, 1);
  await handle.dispose(); await h.ctx.fiber.dispose();
});

test('a provider failure falls back and the original message proceeds', async () => {
  const h = await createHarness({
    plugin,
    responder: (opts) => {
      if (opts.model === 'fast') throw new Error('network down');
      return 'main answer';
    },
    pluginConfig: { provider: 'test', model: 'fast' },
  });
  const handle = await createAgent(h);
  const a = handle.agent;
  a.followup({ role: 'user', id: 'u', content: [{ type: 'text', text: '帮我整理桌面' }], source: { kind: 'user' } });
  await a.whenIdle();
  const users = a.session.snapshotEvents().filter(e => e.type === 'user/message');
  assert.equal(users.length, 2);
  assert.equal(users[1].data.source.status, 'fallback');
  const assistants = a.session.snapshotEvents().filter(e => e.type === 'assistant/message');
  assert.equal(assistants.length, 1);
  await handle.dispose(); await h.ctx.fiber.dispose();
});

test('a timeout falls back without blocking the turn', async () => {
  const h = await createHarness({
    plugin,
    responder: (opts) => opts.model === 'fast' ? { hang: true } : 'main answer',
    pluginConfig: { provider: 'test', model: 'fast', timeoutMs: 1000 },
  });
  const handle = await createAgent(h);
  const a = handle.agent;
  a.followup({ role: 'user', id: 'u', content: [{ type: 'text', text: '帮我整理桌面' }], source: { kind: 'user' } });
  await a.whenIdle();
  const users = a.session.snapshotEvents().filter(e => e.type === 'user/message');
  assert.equal(users.length, 2);
  assert.equal(users[1].data.source.status, 'fallback');
  assert.ok(users[1].data.source.reason.includes('timed out'));
  await handle.dispose(); await h.ctx.fiber.dispose();
});

test('only human messages are interpreted, not injected context', async () => {
  const h = await createHarness({ plugin, responder: () => JSON.stringify(brief), pluginConfig: { provider: 'test', model: 'fast' } });
  const handle = await createAgent(h);
  const a = handle.agent;
  // A synthetic context injection does not open a human turn and produces no
  // plugin brief; the main model still runs once and admits only that context.
  a.followup({ role: 'user', id: 'ctx-1', content: [{ type: 'text', text: 'system reminder' }], source: { kind: 'runtime-context' } });
  await a.whenIdle();
  const briefs = a.session.snapshotEvents().filter(e => e.type === 'user/message' && e.data.source.kind === 'intent-interpreter');
  assert.equal(briefs.length, 0);
  await handle.dispose(); await h.ctx.fiber.dispose();
});

test('a parked interpretation falls back and delivers the original before the adapter resumes', async () => {
  const parked = Promise.withResolvers();
  const h = await createHarness({ plugin, responder: ({ model }) => model === 'fast' ? parked.promise : 'main answer', pluginConfig: { provider: 'test', model: 'fast', timeoutMs: 1000 } });
  const handle = await createAgent(h);
  const a = handle.agent;
  const content = [{ type: 'text', text: '帮我整理桌面' }];
  let watchdog;
  try {
    a.followup({ role: 'user', id: 'parked', content, source: { kind: 'user' } });
    await Promise.race([a.whenIdle(), new Promise((_, reject) => { watchdog = setTimeout(() => reject(new Error('parked adapter held the main turn')), 2200); })]);
    const events = a.session.snapshotEvents();
    const users = events.filter(e => e.type === 'user/message');
    assert.equal(users.length, 2);
    assert.deepEqual(users[0].data.content, content);
    assert.equal(users[1].data.source.originalMessageId, 'parked');
    assert.equal(users[1].data.source.status, 'fallback');
    assert.match(users[1].data.source.reason, /timed out/);
    assert.equal(events.filter(e => e.type === 'assistant/message').length, 1);
  } finally {
    clearTimeout(watchdog);
    parked.resolve(JSON.stringify(brief));
    await a.whenIdle();
    await handle.dispose(); await h.ctx.fiber.dispose();
  }
});

test('cancelling a parked pre-step appends no brief or projection event', async () => {
  const entered = Promise.withResolvers();
  const parked = Promise.withResolvers();
  const h = await createHarness({ plugin, responder: ({ model }) => {
    if (model !== 'fast') return 'main answer';
    entered.resolve();
    return parked.promise;
  }, pluginConfig: { provider: 'test', model: 'fast', timeoutMs: 5000 } });
  const handle = await createAgent(h);
  const a = handle.agent;
  let watchdog;
  try {
    const guard = new Promise((_, reject) => { watchdog = setTimeout(() => reject(new Error('cancel did not settle')), 1500); });
    a.followup({ role: 'user', id: 'cancelled', content: [{ type: 'text', text: '帮我整理桌面' }], source: { kind: 'user' } });
    await Promise.race([entered.promise, guard]);
    a.cancel({ kind: 'user' });
    await Promise.race([a.whenIdle(), guard]);
    const updates = a.session.snapshotEvents().filter(e => e.type === 'user/message' && e.data.source.kind === 'intent-interpreter');
    assert.equal(updates.length, 0, 'no brief record means no projection fold');
    assert.equal(h.adapter.calls.length, 1, 'main model was not dispatched');
  } finally {
    clearTimeout(watchdog);
    parked.resolve(JSON.stringify(brief));
    await a.whenIdle();
    await handle.dispose(); await h.ctx.fiber.dispose();
  }
});

test('incomplete route (provider without model) falls back', async () => {
  const h = await createHarness({ plugin, responder: () => JSON.stringify(brief), pluginConfig: { provider: 'test', model: '' } });
  const handle = await createAgent(h);
  const a = handle.agent;
  a.followup({ role: 'user', id: 'u', content: [{ type: 'text', text: '帮我整理桌面' }], source: { kind: 'user' } });
  await a.whenIdle();
  const users = a.session.snapshotEvents().filter(e => e.type === 'user/message');
  assert.equal(users.length, 2);
  assert.equal(users[1].data.source.status, 'fallback');
  await handle.dispose(); await h.ctx.fiber.dispose();
});

test('a model that returns a tool call is treated as fallback', async () => {
  const h = await createHarness({
    plugin,
    responder: (opts) => opts.model === 'fast' ? { finish: { kind: 'tool-calls' }, tool: true } : 'main answer',
    pluginConfig: { provider: 'test', model: 'fast' },
  });
  const handle = await createAgent(h);
  const a = handle.agent;
  a.followup({ role: 'user', id: 'u', content: [{ type: 'text', text: '帮我整理桌面' }], source: { kind: 'user' } });
  await a.whenIdle();
  const users = a.session.snapshotEvents().filter(e => e.type === 'user/message');
  assert.equal(users.length, 2);
  assert.equal(users[1].data.source.status, 'fallback');
  assert.ok(users[1].data.source.reason.includes('tool'));
  await handle.dispose(); await h.ctx.fiber.dispose();
});

test('projection fold advances counters only for plugin-sourced records', () => {
  const def = plugin.makeProjectionDefinition();
  const init = def.init();
  const unrelated = init;
  const briefEvent = { type: 'user/message', data: { source: { kind: 'intent-interpreter', status: 'ok', route: 'p/m', brief: { kind: 'build', intent: 'i', explicit: [], inferred: [], unknowns: [], acceptance: [], ambiguities: [] } } } };
  const s1 = def.apply(init, { type: 'turn/start', data: {} });
  assert.equal(s1, init);
  const s2 = def.apply(s1, briefEvent);
  assert.equal(s2.okCount, 1);
  assert.equal(s2.latest.brief.kind, 'build');
});

test('resolveRoute prefers config then step selection', () => {
  assert.deepEqual(plugin.resolveRoute({ provider: 'main', model: 'big' }, { provider: 'aux', model: 'fast' }), { kind: 'ok', provider: 'aux', model: 'fast' });
  assert.deepEqual(plugin.resolveRoute({ provider: 'main', model: 'big' }, { provider: '', model: '' }), { kind: 'ok', provider: 'main', model: 'big' });
  assert.equal(plugin.resolveRoute(undefined, { provider: '', model: '' }).kind, 'no-model');
  assert.equal(plugin.resolveRoute({ provider: 'm', model: 'b' }, { provider: 'x', model: '' }).kind, 'invalid-route');
});

test('two human messages in one pre-step each get a brief, in order', async () => {
  const h = await createHarness({
    plugin,
    responder: (opts) => {
      const request = opts.messages?.[0]?.content?.[0]?.text ?? '';
      if (request.includes('第一条')) return JSON.stringify({ ...brief, intent: '第一条' });
      if (request.includes('第二条')) return JSON.stringify({ ...brief, intent: '第二条' });
      return 'main answer';
    },
    pluginConfig: { provider: 'test', model: 'fast' },
  });
  const handle = await createAgent(h);
  const a = handle.agent;
  a.followup({ role: 'user', id: 'm1', content: [{ type: 'text', text: '第一条请求：整理桌面' }], source: { kind: 'user' } });
  a.followup({ role: 'user', id: 'm2', content: [{ type: 'text', text: '第二条请求：写周报' }], source: { kind: 'user' } });
  await a.whenIdle();
  const users = a.session.snapshotEvents().filter(e => e.type === 'user/message').map(e => e.data);
  const humanIds = users.filter(u => u.source.kind === 'user').map(u => u.id);
  assert.deepEqual(humanIds, ['m1', 'm2']);
  const briefs = users.filter(u => u.source.kind === 'intent-interpreter');
  assert.equal(briefs.length, 2);
  assert.equal(briefs[0].source.originalMessageId, 'm1');
  assert.equal(briefs[1].source.originalMessageId, 'm2');
  assert.equal(briefs[0].source.brief.intent, '第一条');
  assert.equal(briefs[1].source.brief.intent, '第二条');
  await handle.dispose(); await h.ctx.fiber.dispose();
});
