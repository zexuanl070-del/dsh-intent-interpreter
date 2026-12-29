import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => readFileSync(resolve(root, rel), 'utf8');

test('manifest declares the running DSH version and bundle patch', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, 'dsh-intent-interpreter');
  assert.equal(pkg.type, 'module');
  assert.match(pkg.engines.dsh, /^\^0\.4\.0-rc\.1$/);
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.exports['./client'], './client.js');
});

test('patch inserts one row with safe defaults', () => {
  const patch = read('cordis.patch.yml');
  assert.match(patch, /-\s+id:\s+intent-interpreter\s*\n\s+name:\s+dsh-intent-interpreter/);
  assert.match(patch, /enabled:\s+true/);
  assert.match(patch, /provider:\s+''/);
  assert.match(patch, /model:\s+''/);
});

test('locale files carry plain-text localized metadata', () => {
  for (const lang of ['en', 'zh']) {
    const meta = JSON.parse(read(`locale/${lang}.json`)).meta;
    assert.ok(meta.title.length > 0);
    assert.ok(meta.description.length > 0);
    assert.ok(!/[<>]/.test(meta.title + meta.description));
  }
});

test('detail document exists and is non-empty', () => {
  assert.ok(statSync(resolve(root, 'docs/DETAIL.md')).size > 0);
});

test('icon is a bounded SVG without scripts or styles', () => {
  assert.ok(statSync(resolve(root, 'icon.svg')).size <= 256 * 1024);
  const icon = read('icon.svg');
  assert.ok(icon.includes('<svg'));
  assert.ok(!/<script/i.test(icon));
  assert.ok(!/<style/i.test(icon));
});

test('host runtime is free of credential and profile-file access', () => {
  const source = read('index.js') + read('src/core.js');
  assert.ok(!/require\(['"](?:node:)?fs['"]\)|readFileSync|writeFileSync/.test(source));
  assert.ok(!/(?:api[_-]?key|password|token|secret)\s*[:=]/i.test(source));
  assert.ok(!/DSH_PROFILE_DIR|\.dsh\/profiles/.test(source));
});

test('browser bundle exists after build and loads through the module loader', () => {
  assert.ok(existsSync(resolve(root, 'client.js')));
  const client = read('client.js');
  assert.ok(client.includes('window.__ModuleLoader__.load'));
  assert.ok(client.includes('dsh-intent-interpreter'));
});

test('shipped files referenced by package.json all exist', () => {
  const pkg = JSON.parse(read('package.json'));
  for (const pattern of pkg.files) {
    if (pattern.includes('*')) continue;
    assert.ok(existsSync(resolve(root, pattern)), `missing ${pattern}`);
  }
});
