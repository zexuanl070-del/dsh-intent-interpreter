import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import http from 'node:http';
const require = createRequire(import.meta.url);
const core = require('../lib/refine.cjs');

test('chatUrl normalizes base URLs', () => {
  assert.equal(core.chatUrl('https://api.openai.com/v1'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(core.chatUrl('https://api.openai.com'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(core.chatUrl('https://api.deepseek.com/v1/chat/completions'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(core.chatUrl('http://localhost:11434/v1/'), 'http://localhost:11434/v1/chat/completions');
});

test('parseModelOutput validates strict JSON brief', () => {
  const good = { kind: 'build', intent: '整理桌面', explicit: ['按类型'], inferred: [], unknowns: [], acceptance: [], ambiguities: [] };
  assert.ok(core.parseModelOutput(JSON.stringify(good)));
  assert.equal(core.parseModelOutput('not json'), null);
  assert.equal(core.parseModelOutput(JSON.stringify({ ...good, kind: 'nope' })), null);
  assert.equal(core.parseModelOutput(JSON.stringify({ ...good, extra: 1 })), null);
  const fenced = '```json\n' + JSON.stringify(good) + '\n```';
  assert.ok(core.parseModelOutput(fenced));
});

test('shouldTranslate skips small talk and opt-out', () => {
  assert.equal(core.shouldTranslate('你好'), false);
  assert.equal(core.shouldTranslate('不用翻译了'), false);
  assert.equal(core.shouldTranslate('帮我整理桌面'), true);
});

test('interpret calls an OpenAI-compatible endpoint and returns rendered brief', async () => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(req.headers.authorization, 'Bearer test-key');
      const parsed = JSON.parse(body);
      assert.equal(parsed.model, 'test-model');
      assert.equal(parsed.messages[0].role, 'system');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ kind: 'plan', intent: '做一个计划', explicit: ['列步骤'], inferred: [], unknowns: [], acceptance: ['有清单'], ambiguities: [] }) } }] }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/v1`;
  try {
    const result = await core.interpret('帮我做个计划', { INTENT_API_BASE: base, INTENT_API_KEY: 'test-key', INTENT_MODEL: 'test-model' });
    assert.ok(result.text.includes('<<<intent-brief>>>'));
    assert.ok(result.text.includes('kind: plan'));
    assert.ok(result.text.includes('original request above is authoritative'));
  } finally { server.close(); }
});

test('interpret returns null on HTTP error, invalid JSON, and timeout without throwing', async () => {
  const server = http.createServer((req, res) => {
    if (req.url.includes('bad')) return res.end(JSON.stringify({ choices: [{ message: { content: 'not json' } }] }));
    if (req.url.includes('err')) { res.statusCode = 500; return res.end('boom'); }
    // hang
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const bad = await core.interpret('帮我', { INTENT_API_BASE: `http://127.0.0.1:${port}/bad`, INTENT_MODEL: 'm', INTENT_TIMEOUT_MS: '2000' });
    assert.equal(bad.text, undefined);
    const err = await core.interpret('帮我', { INTENT_API_BASE: `http://127.0.0.1:${port}/err`, INTENT_MODEL: 'm', INTENT_TIMEOUT_MS: '2000' });
    assert.equal(err.text, undefined);
    const started = Date.now();
    const hang = await core.interpret('帮我', { INTENT_API_BASE: `http://127.0.0.1:${port}/hang`, INTENT_MODEL: 'm', INTENT_TIMEOUT_MS: '1000' });
    assert.equal(hang.text, undefined);
    assert.ok(Date.now() - started >= 900);
  } finally { server.close(); }
});
