/**
 * Install the exact DSH 0.4.0-rc.2 host packages used by test/harness.mjs into
 * `.work/dsh-runtime` (git-ignored). This never touches a DSH profile, the
 * Desktop app, or ~/.dsh: it is a private copy used only by the tests.
 *
 *   node scripts/install-test-runtime.mjs
 *
 * Set DSH_RUNTIME_DIR to reuse a pre-installed directory instead.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, '.work', 'dsh-runtime');
mkdirSync(target, { recursive: true });

const manifestPath = resolve(target, 'package.json');
const expected = {
  name: 'dsh-runtime-test-fixture', private: true, type: 'module',
  dependencies: {
    '@deepseek-ai/cordis': '4.3.0',
    '@deepseek-ai/dsh-agent': '0.4.0-rc.2',
    '@deepseek-ai/dsh-agent-loop': '0.4.0-rc.2',
    '@deepseek-ai/dsh-error': '0.4.0-rc.2',
    '@deepseek-ai/dsh-llm': '0.4.0-rc.2',
    '@deepseek-ai/dsh-scope': '0.4.0-rc.2',
    '@deepseek-ai/dsh-session': '0.4.0-rc.2',
    '@deepseek-ai/dsh-session-data': '0.4.0-rc.2',
    '@deepseek-ai/dsh-session-projection': '0.4.0-rc.2',
    '@deepseek-ai/dsh-session-store': '0.4.0-rc.2',
    '@deepseek-ai/dsh-system-prompt': '0.4.0-rc.2',
    '@deepseek-ai/dsh-tool-registry-native': '0.4.0-rc.2',
    '@deepseek-ai/dsh-tools': '0.4.0-rc.2',
    '@deepseek-ai/schemastery': '3.21.0',
  },
};
let current = null;
try { current = JSON.parse(readFileSync(manifestPath, 'utf8')); } catch { /* write below */ }
if (!current || JSON.stringify(current.dependencies) !== JSON.stringify(expected.dependencies)) {
  writeFileSync(manifestPath, JSON.stringify(expected, null, 2) + '\n', 'utf8');
}

const installed = resolve(target, 'node_modules', '@deepseek-ai', 'dsh-agent-loop', 'package.json');
if (existsSync(installed)) {
  const v = JSON.parse(readFileSync(installed, 'utf8')).version;
  console.log(`test runtime already installed: @deepseek-ai/dsh-agent-loop@${v} in ${target}`);
} else {
  console.log(`installing test runtime into ${target} (isolated npm prefix; no profile is touched)`);
  execFileSync(process.env.NPM_BIN || 'npm', ['install', '--prefix', target, '--no-audit', '--no-fund', '--ignore-scripts'], {
    stdio: 'inherit', cwd: target,
  });
}
console.log('done. test/harness.mjs will pick .work/dsh-runtime automatically; DSH_RUNTIME_DIR overrides it.');
