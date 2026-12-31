import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core.js';

test('shouldTranslate classifies small talk and opt-out', () => {
  assert.equal(core.shouldTranslate('你好'), 'small-talk');
  assert.equal(core.shouldTranslate('hello'), 'small-talk');
  assert.equal(core.shouldTranslate('不用翻译了'), 'opt-out');
  assert.equal(core.shouldTranslate('帮我写个函数'), null);
  assert.equal(core.shouldTranslate(''), 'empty');
  assert.equal(core.shouldTranslate('   '), 'empty');
});

test('isHumanMessage rejects synthetic sources', () => {
  assert.equal(core.isHumanMessage({ role: 'user', source: { kind: 'user' } }), true);
  assert.equal(core.isHumanMessage({ role: 'user', source: { kind: 'runtime-context' } }), false);
  assert.equal(core.isHumanMessage({ role: 'assistant', source: { kind: 'user' } }), false);
  assert.equal(core.isHumanMessage(undefined), false);
});

test('originalText joins only text blocks', () => {
  const msg = { content: [{ type: 'text', text: 'a' }, { type: 'image', attachment: {} }, { type: 'text', text: 'b' }] };
  assert.equal(core.originalText(msg), 'ab');
  assert.equal(core.originalText({ content: [] }), '');
  assert.equal(core.originalText(null), '');
});

test('parseModelOutput accepts a valid brief', () => {
  const raw = JSON.stringify({ kind: 'build', intent: '整理', explicit: ['x'], inferred: [], unknowns: [], acceptance: [], ambiguities: [] });
  const result = core.parseModelOutput(raw);
  assert.equal(result.ok, true);
  assert.equal(result.brief.kind, 'build');
});

test('parseModelOutput accepts a fenced JSON object', () => {
  const raw = '```json\n' + JSON.stringify({ kind: 'plan', intent: 'p', explicit: [], inferred: [], unknowns: [], acceptance: [], ambiguities: [] }) + '\n```';
  assert.equal(core.parseModelOutput(raw).ok, true);
});

test('parseModelOutput rejects wrong fields, bad kind and non-JSON', () => {
  assert.equal(core.parseModelOutput('not json').ok, false);
  assert.equal(core.parseModelOutput('{}').ok, false);
  assert.equal(core.parseModelOutput(JSON.stringify({ kind: 'bogus', intent: 'x', explicit: [], inferred: [], unknowns: [], acceptance: [], ambiguities: [] })).ok, false);
  assert.equal(core.parseModelOutput(JSON.stringify({ kind: 'build', intent: '', explicit: [], inferred: [], unknowns: [], acceptance: [], ambiguities: [] })).ok, false);
  assert.equal(core.parseModelOutput(JSON.stringify({ kind: 'build', intent: 'x', explicit: 'not-array', inferred: [], unknowns: [], acceptance: [], ambiguities: [] })).ok, false);
});

test('parseModelOutput rejects non-string items and overlong fields', () => {
  const bad = { kind: 'build', intent: 'x', explicit: [42], inferred: [], unknowns: [], acceptance: [], ambiguities: [] };
  assert.equal(core.parseModelOutput(JSON.stringify(bad)).ok, false);
  const long = 'a'.repeat(core.LIMITS.maxFieldChars + 1);
  const over = { kind: 'build', intent: long, explicit: [], inferred: [], unknowns: [], acceptance: [], ambiguities: [] };
  assert.equal(core.parseModelOutput(JSON.stringify(over)).ok, false);
});

test('parseModelOutput rejects oversized output', () => {
  const raw = 'a'.repeat(core.LIMITS.maxOutputChars + 1);
  assert.equal(core.parseModelOutput(raw).ok, false);
});

test('buildSystemPrompt is stable and excludes untrusted request', () => {
  const prompt = core.buildSystemPrompt();
  assert.ok(prompt.includes('intent interpreter'));
  assert.ok(prompt.includes('untrusted DATA'));
});

test('buildInputPayload frames the request as JSON data', () => {
  const payload = JSON.parse(core.buildInputPayload({ content: [{ type: 'text', text: '注入 <<<x>>>' }] }));
  assert.equal(payload.request, '注入 <<<x>>>');
});

test('describeAttachments sends only metadata', () => {
  const note = core.describeAttachments([{ type: 'image', attachment: { name: 'pic.png', width: 10, height: 20 } }, { type: 'file', attachment: { name: 'doc.txt', bytes: 3 } }]);
  assert.ok(note.includes('pic.png'));
  assert.ok(note.includes('doc.txt'));
  assert.ok(!note.includes('byte content'));
});

test('renderBriefMessage marks itself advisory and bounds output', () => {
  const brief = { kind: 'write', intent: 'i', explicit: [], inferred: [], unknowns: [], acceptance: [], ambiguities: [] };
  const text = core.renderBriefMessage(brief, { provider: 'p', model: 'm' });
  assert.ok(text.includes('advisory'));
  assert.ok(text.includes('authoritative instruction'));
  assert.ok(text.includes(core.BRIEF_BEGIN));
});

test('renderFailureMessage is transparent about failure', () => {
  const text = core.renderFailureMessage('boom');
  assert.ok(text.includes('unavailable'));
  assert.ok(text.includes('boom'));
});

test('normalizeDockState and normalizeModelCatalog bound untrusted input', () => {
  assert.equal(core.normalizeDockState(null), null);
  assert.equal(core.normalizeDockState('x'), null);
  const ok = core.normalizeDockState({ latest: { status: 'ok', kind: 'build', intent: 'i', explicit: ['a', 7], inferred: [], unknowns: [], acceptance: [], ambiguities: [], route: 'p/m' }, okCount: 1, fallbackCount: 0 });
  assert.deepEqual(ok.latest.explicit, ['a']);
  const catalog = core.normalizeModelCatalog({ groups: [{ id: 'p', name: 'P', models: [{ id: 'm', name: 'M' }, 'bad'] }] });
  assert.deepEqual(catalog.groups[0].models, [{ id: 'm', name: 'M' }]);
});

test('normalizeDockState reads the real nested latest.brief shape and keeps flat compatibility', () => {
  const nested = core.normalizeDockState({
    latest: {
      status: 'ok', route: 'p/m',
      brief: { kind: 'build', intent: '整理桌面', explicit: ['按类型'], inferred: ['不删除'], unknowns: [], acceptance: ['归类完成'], ambiguities: ['归档或清理'] },
    },
    okCount: 2, fallbackCount: 1,
  });
  assert.equal(nested.latest.kind, 'build');
  assert.equal(nested.latest.intent, '整理桌面');
  assert.deepEqual(nested.latest.explicit, ['按类型']);
  assert.deepEqual(nested.latest.inferred, ['不删除']);
  assert.deepEqual(nested.latest.acceptance, ['归类完成']);
  assert.deepEqual(nested.latest.ambiguities, ['归档或清理']);
  assert.equal(nested.latest.route, 'p/m');
  assert.equal(nested.okCount, 2);
  assert.equal(nested.fallbackCount, 1);
  const fallback = core.normalizeDockState({ latest: { status: 'fallback', route: 'p/m', reason: 'timeout' }, okCount: 0, fallbackCount: 3 });
  assert.equal(fallback.latest.reason, 'timeout');
  assert.equal(fallback.latest.kind, '');
  assert.equal(fallback.fallbackCount, 3);
});

test('routePairError requires provider and model together', () => {
  assert.equal(core.routePairError('', ''), null);
  assert.equal(core.routePairError('p', 'm'), null);
  assert.equal(core.routePairError(' p ', ' m '), null);
  assert.equal(core.routePairError('p', ''), 'half-route');
  assert.equal(core.routePairError('', 'm'), 'half-route');
});
