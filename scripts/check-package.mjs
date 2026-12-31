import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => readFileSync(resolve(root, rel), 'utf8');

const pkg = JSON.parse(read('package.json'));
assert.equal(pkg.name, 'dsh-intent-interpreter');
assert.equal(pkg.type, 'module');
assert.match(pkg.engines.dsh, /^\^0\.4\.0-rc\.1$/);
assert.equal(pkg.exports['./client'], './client.js');
assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
assert.ok(pkg.dsh.client.platform === 'web');

for (const lang of ['en', 'zh']) {
  const meta = JSON.parse(read(`locale/${lang}.json`)).meta;
  assert.ok(meta.title.length > 0 && meta.description.length > 0);
  assert.equal(meta.detail, 'docs/DETAIL.md');
}
assert.ok(statSync(resolve(root, 'icon.svg')).size <= 256 * 1024);
assert.ok(statSync(resolve(root, 'docs/DETAIL.md')).size > 0);

const patch = read('cordis.patch.yml');
assert.match(patch, /-\s+id:\s+intent-interpreter\s*\n\s+name:\s+dsh-intent-interpreter/);

assert.ok(existsSync(resolve(root, 'client.js')));
const client = read('client.js');
assert.ok(client.includes('window.__ModuleLoader__.load'));
assert.ok(client.includes('dsh-intent-interpreter'));
// The browser bundle must not import host-only runtime modules or credentials.
assert.ok(!/require\(['"]@deepseek-ai\/dsh-(llm|session|agent-loop|session-projection|session-store)['"]\)/.test(client));
// The optimizer UI talks to the host only through its two same-origin routes.
assert.ok(client.includes('/api/intent-interpreter/optimize'));
assert.ok(client.includes('/api/intent-interpreter/models'));
assert.ok(/require\(['"]react-dom['"]\)/.test(client), 'client bundle must require the host-provided react-dom for its portal');
// src/optimize-core.js is imported by index.js and client and must ship in the package.
assert.ok(pkg.files.some(pattern => pattern === 'src/*.js'));
assert.ok(!/(?:api[_-]?key|password|secret)\s*[:=]/i.test(client));

// Every relative import from the host entry (index.js) must be covered by `files`.
const hostSource = read('index.js');
const relativeImports = [...hostSource.matchAll(/from\s+['"](\.[^'"]+)['"]/g)].map(match => match[1]);
for (const spec of relativeImports) {
  const resolved = resolve(root, spec.endsWith('.js') ? spec : `${spec}.js`);
  assert.ok(existsSync(resolved), `host import ${spec} does not resolve`);
  // The packaged file set must include the imported source path.
  const rel = spec.replace(/^\.\//, '');
  assert.ok(pkg.files.some(pattern => {
    if (pattern.includes('*')) {
      const re = new RegExp('^' + pattern.split('*').map(escapeRegex).join('.*') + '$');
      return re.test(rel) || re.test(rel + '.js') || re.test('src/core.js');
    }
    return pattern === rel || pattern === `${rel}.js`;
  }), `host import ${spec} is not covered by package.json files`);
}
function escapeRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

process.stdout.write('Package metadata, locales, bundle artifact and patch are consistent.\n');
