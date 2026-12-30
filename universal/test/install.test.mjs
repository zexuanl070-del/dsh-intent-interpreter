import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';

const BIN = resolve(import.meta.dirname, '../bin/intent-interpreter.cjs');
const HOOK = resolve(import.meta.dirname, '../hooks/user-prompt-submit.cjs');

/** Run a child Node script asynchronously (so in-process mock servers can answer). */
function runNode(script, args, { env, input } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [script, ...args], { env });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => stdout += d);
    child.stderr.on('data', d => stderr += d);
    child.on('error', reject);
    child.on('close', code => resolvePromise({ status: code, stdout, stderr }));
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}

/** A throwaway HOME + explicit INTENT_* paths so nothing can reach the real user dir. */
function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'ii-install-'));
  const home = join(root, 'home');
  const binHome = join(root, 'bin');
  mkdirSync(home, { recursive: true });
  mkdirSync(binHome, { recursive: true });
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(INTENT_|CODEX_HOME$|HOME$)/.test(k)) continue;
    env[k] = v;
  }
  env.HOME = home;
  env.INTENT_HOME = join(home, '.intent-interpreter');
  env.INTENT_CONFIG = join(home, '.intent-interpreter.json');
  env.CODEX_HOME = join(root, 'codex-home');
  return { root, home, env };
}

test('--print previews without writing config, runtime, or client hooks', async () => {
  const { home, env } = sandbox();
  const r = await runNode(BIN, ['install', '--target', 'all', '--base', 'http://127.0.0.1:9/v1', '--model', 'm', '--key', 'secret', '--print'], { env });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\[dry\] runtime/);
  assert.match(r.stdout, /"apiKey":"\*\*\*"/);
  assert.equal(existsSync(join(home, '.intent-interpreter.json')), false);
  assert.equal(existsSync(join(home, '.intent-interpreter')), false);
  assert.equal(existsSync(join(home, '.claude')), false);
  assert.equal(existsSync(join(home, '.codex')), false);
  assert.equal(existsSync(env.CODEX_HOME), false);
  assert.doesNotMatch(r.stdout, /secret/);
});

test('install copies a stable runtime and the copied hook actually injects a brief', async () => {
  const { home, env } = sandbox();
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ kind: 'build', intent: '整理桌面', explicit: ['按类型'], inferred: [], unknowns: [], acceptance: [], ambiguities: [] }) } }] }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const r = await runNode(BIN, ['install', '--target', 'claude', '--base', `http://127.0.0.1:${port}/v1`, '--model', 'mock-model', '--key', 'sk-test', '--timeout', '4000'], { env });
    assert.equal(r.status, 0, r.stderr);

    const runtime = join(home, '.intent-interpreter', 'runtime');
    assert.ok(existsSync(join(runtime, 'hooks', 'user-prompt-submit.cjs')));
    assert.ok(existsSync(join(runtime, 'lib', 'refine.cjs')));

    const settings = JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'));
    const command = settings.hooks.UserPromptSubmit[0].hooks[0].command;
    assert.ok(command.includes(join(runtime, 'hooks', 'user-prompt-submit.cjs')));
    assert.ok(!command.includes('/universal/hooks/'), 'must not depend on the package/npx location');

    const configPath = join(home, '.intent-interpreter.json');
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    assert.equal(cfg.apiBase, `http://127.0.0.1:${port}/v1`);
    assert.equal(cfg.model, 'mock-model');
    assert.equal(cfg.apiKey, 'sk-test');
    assert.equal(cfg.timeoutMs, 4000);
    assert.equal(statSync(configPath).mode & 0o777, 0o600);

    // Run the runtime copy exactly as the client would.
    const hookResult = await runNode(join(runtime, 'hooks', 'user-prompt-submit.cjs'), [], {
      env, input: JSON.stringify({ prompt: '帮我按类型整理桌面', hook_event_name: 'UserPromptSubmit' }),
    });
    assert.equal(hookResult.status, 0, hookResult.stderr);
    const out = JSON.parse(hookResult.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.match(out.hookSpecificOutput.additionalContext, /intent: 整理桌面/);
  } finally {
    server.close();
  }
});

test('install is idempotent, merges existing hooks, and updates a stale command', async () => {
  const { home, env } = sandbox();
  const settingsDir = join(home, '.claude');
  mkdirSync(settingsDir, { recursive: true });
  const settingsFile = join(settingsDir, 'settings.json');
  writeFileSync(settingsFile, JSON.stringify({
    theme: 'dark',
    hooks: { UserPromptSubmit: [{ matcher: '', hooks: [{ type: 'command', command: 'node "/old/place/user-prompt-submit.cjs"' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [] }] },
  }));
  const args = ['install', '--target', 'claude', '--base', 'http://127.0.0.1:9/v1', '--model', 'm'];
  const first = await runNode(BIN, args, { env });
  assert.equal(first.status, 0, first.stderr);
  const second = await runNode(BIN, args, { env });
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /already present/);

  const data = JSON.parse(readFileSync(settingsFile, 'utf8'));
  assert.equal(data.theme, 'dark');
  assert.equal(data.hooks.PreToolUse.length, 1);
  assert.equal(data.hooks.UserPromptSubmit.length, 1);
  const commands = data.hooks.UserPromptSubmit.flatMap(g => g.hooks.map(h => h.command));
  assert.equal(commands.length, 1);
  assert.ok(commands[0].includes(join(home, '.intent-interpreter', 'runtime', 'hooks', 'user-prompt-submit.cjs')));
});

test('codex target respects CODEX_HOME and never creates ~/.codex', async () => {
  const { home, env } = sandbox();
  const r = await runNode(BIN, ['install', '--target', 'codex', '--base', 'http://127.0.0.1:9/v1', '--model', 'm'], { env });
  assert.equal(r.status, 0, r.stderr);
  const file = join(env.CODEX_HOME, 'hooks.json');
  assert.ok(existsSync(file));
  const data = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(data.hooks.UserPromptSubmit[0].hooks[0].type, 'command');
  assert.equal(existsSync(join(home, '.codex')), false);
});

test('reinstall merges config and keeps a previously stored apiKey', async () => {
  const { home, env } = sandbox();
  const configPath = join(home, '.intent-interpreter.json');
  writeFileSync(configPath, JSON.stringify({ apiBase: 'http://old/v1', model: 'old', apiKey: 'sk-keep', custom: true }), { mode: 0o600 });
  const r = await runNode(BIN, ['install', '--target', 'claude', '--base', 'http://new/v1', '--model', 'new-model'], { env });
  assert.equal(r.status, 0, r.stderr);
  const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
  assert.equal(cfg.apiBase, 'http://new/v1');
  assert.equal(cfg.model, 'new-model');
  assert.equal(cfg.apiKey, 'sk-keep');
  assert.equal(cfg.custom, true);
  assert.equal(statSync(configPath).mode & 0o777, 0o600);
});

test('--version prints the package version', async () => {
  const r = await runNode(BIN, ['--version'], { env: process.env });
  assert.equal(r.status, 0);
  assert.match(r.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('brief subcommand prints a brief using env config', async () => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ kind: 'plan', intent: '整理桌面', explicit: [], inferred: [], unknowns: [], acceptance: [], ambiguities: [] }) } }] }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const env = { ...process.env, HOME: mkdtempSync(join(tmpdir(), 'ii-brief-')), INTENT_API_BASE: `http://127.0.0.1:${server.address().port}/v1`, INTENT_MODEL: 'm' };
    delete env.INTENT_CONFIG;
    const r = await runNode(BIN, ['brief', '帮我按类型整理桌面'], { env });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /intent: 整理桌面/);
    assert.match(r.stdout, /<<<intent-brief>>>/);
  } finally {
    server.close();
  }
});

// Keep the source hook path referenced so bundlers/linters see it is intentional.
assert.ok(existsSync(dirname(HOOK)));
