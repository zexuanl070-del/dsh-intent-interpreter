/**
 * Isolated real-browser UI verification. Mounts the actual packaged client.js
 * with real React 19 and a minimal in-memory DSH contract fixture, then checks
 * the settings section and composer dock in light and dark themes.
 * Never installs into a profile and makes no network calls.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const artifacts = resolve(root, 'test/artifacts');
const work = resolve(root, '.work');
mkdirSync(artifacts, { recursive: true });
mkdirSync(work, { recursive: true });

const reactGlobal = resolve(work, 'react.global.js');
execFileSync(resolve(root, 'node_modules/.bin/esbuild'), [
  'node_modules/react/index.js', '--bundle', '--format=iife', '--global-name=React',
  '--define:process.env.NODE_ENV="production"', `--outfile=${reactGlobal}`, '--log-level=warning',
], { cwd: root });
writeFileSync(resolve(work, 'react-alias.cjs'), 'module.exports = window.React;\n', 'utf8');
const reactDomEntry = resolve(work, 'react-dom-entry.cjs');
const reactDomGlobal = resolve(work, 'react-dom.global.js');
writeFileSync(reactDomEntry, 'window.ReactDOM = require("react-dom/client");\n', 'utf8');
execFileSync(resolve(root, 'node_modules/.bin/esbuild'), [
  reactDomEntry, '--bundle', '--format=iife', '--alias:react=./.work/react-alias.cjs',
  '--define:process.env.NODE_ENV="production"', `--outfile=${reactDomGlobal}`, '--log-level=warning',
], { cwd: root });

const executablePath = process.env.CHROME_PATH || '/Users/a123/Library/Caches/ms-playwright/chromium-1208/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
if (!existsSync(executablePath)) throw new Error('Set CHROME_PATH to a Chromium executable.');

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><title>Intent interpreter · isolated fixture</title>
<style>
  html, body { margin: 0; height: 100%; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: 14px -apple-system, sans-serif; }
  #root[data-theme="light"] { --dsw-alias-bg-base:#fff; --dsw-alias-bg-layer-1:#fbfcfd; --dsw-alias-label-primary:#101828; --dsw-alias-label-secondary:#475467; --dsw-alias-label-tertiary:#667085; --dsw-alias-brand-primary:#4f46e5; }
  #root[data-theme="dark"] { --dsw-alias-bg-base:#171a21; --dsw-alias-bg-layer-1:#20242c; --dsw-alias-label-primary:#f2f4f7; --dsw-alias-label-secondary:#cbd5e1; --dsw-alias-label-tertiary:#9aa8bc; --dsw-alias-brand-primary:#b4c5ff; }
  .fixture-root { padding: 16px; max-width: 760px; }
  .fixture-section { border: 1px solid var(--dsw-alias-label-tertiary); border-radius: 8px; padding: 16px; margin: 16px 0; }
  h2 { margin: 0 0 12px; font-size: 14px; }
</style></head>
<body><div id="root" data-theme="light"></div>
<script src="/react.js"></script>
<script src="/react-dom.js"></script>
<script src="/fixture.js"></script>
<script src="/client.js"></script>
</body></html>`;

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  try {
    if (url.pathname === '/') { response.setHeader('Content-Type', 'text/html'); response.end(html); return; }
    if (url.pathname === '/react.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(readFileSync(reactGlobal)); return; }
    if (url.pathname === '/react-dom.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(readFileSync(reactDomGlobal)); return; }
    if (url.pathname === '/fixture.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(readFileSync(resolve(root, 'test/ui-fixture.js'))); return; }
    if (url.pathname === '/client.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(readFileSync(resolve(root, 'client.js'))); return; }
    if (url.pathname === '/favicon.ico') { response.statusCode = 204; response.end(); return; }
    response.statusCode = 404; response.end('not found');
  } catch (error) { response.statusCode = 500; response.end(String(error)); }
});
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 900 }, colorScheme: 'light' });
const errors = [];
page.on('pageerror', error => errors.push(`pageerror: ${error.stack || error.message}`));
page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });

let checks = 0;
function check(value, label) { checks++; assert.ok(value, label); }

try {
  await page.goto(url, { waitUntil: 'load' });
  assert.equal(await page.evaluate(() => window.__fixture.load()), true, 'plugin mounted');

  // Settings section renders with title and controls.
  await page.waitForSelector('.fixture-section');
  check((await page.locator('.fixture-section').count()) === 2, 'both settings and dock sections render');
  check((await page.locator('.fixture-section h2').allInnerTexts()).join('|') === 'Settings|Dock', 'sections are labelled');
  check((await page.locator('.fixture-section').first().innerText()).includes('意图理解'), 'Chinese settings title');
  check((await page.locator('input[type="checkbox"]').count()) === 1, 'enable checkbox');
  check((await page.locator('input[type="text"]').count()) === 2, 'provider and model text fields');

  // Dock shows the ok brief kind.
  check((await page.locator('.fixture-section').nth(1).innerText()).includes('任务单已生成'), 'dock shows ok label');

  // Toggle enabled off and save: the fixture records the mutation ops.
  await page.locator('input[type="checkbox"]').uncheck();
  await page.getByRole('button', { name: '保存' }).click();
  await page.waitForFunction(() => window.__fixture.saves.length === 1);
  const saved = await page.evaluate(() => window.__fixture.saves[0]);
  check(saved.ops.some(op => op.path[0] === 'enabled' && op.value === false), 'save writes enabled=false');

  // Locale switch: the registrations' label thunks re-read the active locale.
  const labelsBefore = await page.evaluate(() => window.__fixture.registrations.map(r => typeof r.options.label === 'function' ? r.options.label() : (r.options.label ?? '')));
  check(labelsBefore.join('|').includes('意图理解'), 'zh label thunk resolves');
  await page.evaluate(() => window.__fixture.setLocale('en'));
  const labelsAfter = await page.evaluate(() => window.__fixture.registrations.map(r => typeof r.options.label === 'function' ? r.options.label() : (r.options.label ?? '')));
  check(labelsAfter.join('|').includes('Intent interpreter'), 'label thunk follows locale change');

  // Light screenshot.
  await page.evaluate(() => { document.getElementById('root').dataset.theme = 'light'; });
  await page.screenshot({ path: resolve(artifacts, 'ui-light.png') });

  // Dark theme applies tokens: the settings root reads --dsw-alias-label-primary for color.
  await page.evaluate(() => { document.getElementById('root').dataset.theme = 'dark'; });
  await page.waitForTimeout(100);
  const dark = await page.evaluate(() => {
    const el = document.querySelector('.dii-root');
    return { fg: getComputedStyle(el).color };
  });
  check(dark.fg === 'rgb(242, 244, 247)', 'dark text token applied to settings surface');
  await page.screenshot({ path: resolve(artifacts, 'ui-dark.png') });

  check(errors.length === 0, 'no page or console errors: ' + errors.join(' | '));
  console.log(`UI verification passed (${checks} checks). Screenshots in test/artifacts/.`);
} finally {
  await page.evaluate(() => window.__fixture.dispose()).catch(() => {});
  await browser.close();
  server.close();
}
