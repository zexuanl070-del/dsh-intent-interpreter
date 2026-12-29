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
