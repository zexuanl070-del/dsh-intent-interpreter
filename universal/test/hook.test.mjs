import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
const require = createRequire(import.meta.url);
const hook = require('node:path').resolve(import.meta.dirname, '../hooks/user-prompt-submit.cjs');

test('hook emits hookSpecificOutput JSON for a valid prompt', async () => {
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ kind: 'build', intent: '整理桌面', explicit: ['分类'], inferred: [], unknowns: [], acceptance: [], ambiguities: [] }) } }] }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const cfg = mkdtempSync(join(tmpdir(), 'ii-'));
  const cfgFile = join(cfg, 'config.json');
  writeFileSync(cfgFile, JSON.stringify({ apiBase: `http://127.0.0.1:${server.address().port}/v1`, model: 'm', apiKey: 'k', timeoutMs: 3000 }));
  try {
    const r = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [hook], { env: { ...process.env, INTENT_CONFIG: cfgFile } });
      let stdout = '', stderr = '';
      child.stdout.on('data', d => stdout += d);
      child.stderr.on('data', d => stderr += d);
      child.on('error', reject);
      child.on('close', code => resolve({ status: code, stdout, stderr }));
      child.stdin.end(JSON.stringify({ prompt: '帮我按类型整理桌面', hook_event_name: 'UserPromptSubmit' }));
    });
    assert.equal(r.status, 0);
    const out = JSON.parse(r.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.ok(out.hookSpecificOutput.additionalContext.includes('<<<intent-brief>>>'));
    assert.ok(out.hookSpecificOutput.additionalContext.includes('kind: build'));
  } finally { server.close(); }
});

test('hook prints nothing on unconfigured env and exits 0', () => {
  const r = spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ prompt: '帮我整理桌面' }),
    env: { PATH: process.env.PATH, HOME: '/nonexistent-ii-home' },
    encoding: 'utf8', timeout: 8000,
  });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), '');
});

test('hook prints nothing on malformed stdin and exits 0', () => {
  const r = spawnSync(process.execPath, [hook], { input: 'not json', env: { ...process.env, HOME: '/nonexistent-ii-home' }, encoding: 'utf8', timeout: 5000 });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), '');
});

test('shouldTranslate skips small talk so no model call is made', () => {
  const core = require('../lib/refine.cjs');
  assert.equal(core.shouldTranslate('你好'), false);
  assert.equal(core.shouldTranslate('帮我按类型整理桌面'), true);
});
