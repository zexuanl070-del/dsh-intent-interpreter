/**
 * Isolated real-browser UI verification for dsh-intent-interpreter 0.4.0.
 * Loads the packaged client.js with real React 19 and a minimal in-memory
 * DSH 0.4.0 contract fixture (composer input.right + input.overlay portalled
 * to document.body, composer.dock, settings.section). Never installs into a
 * profile and makes no real network calls.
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
// Build the FULL react-dom (which exposes createPortal) plus createRoot from react-dom/client,
// so the page has the same surface the real DSH module loader provides.
writeFileSync(resolve(work, 'react-dom-client-entry.cjs'), 'window.__ReactDOMClient = require("react-dom/client");\n', 'utf8');
writeFileSync(reactDomEntry, [
  'const RD = require("react-dom");',
  'Object.assign(window, { ReactDOM: Object.assign({}, RD, { createRoot: window.__ReactDOMClient.createRoot, hydrateRoot: window.__ReactDOMClient.hydrateRoot }) });',
  '',
].join('\n'), 'utf8');
for (const entry of [resolve(work, 'react-dom-client-entry.cjs'), reactDomEntry]) {
  execFileSync(resolve(root, 'node_modules/.bin/esbuild'), [
    entry, '--bundle', '--format=iife', '--alias:react=./.work/react-alias.cjs',
    '--define:process.env.NODE_ENV="production"', `--outfile=${entry === reactDomEntry ? reactDomGlobal : resolve(work, 'react-dom-client.global.js')}`, '--log-level=warning',
  ], { cwd: root });
}

const executablePath = process.env.CHROME_PATH || '/Users/a123/Library/Caches/ms-playwright/chromium-1208/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
if (!existsSync(executablePath)) throw new Error('Set CHROME_PATH to a Chromium executable.');

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><title>Intent interpreter · isolated fixture</title>
<style>
  html, body { margin: 0; height: 100%; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: 14px -apple-system, sans-serif; }
  html[data-theme="light"] { --dsw-alias-bg-base:#fff; --dsw-alias-bg-layer-1:#fbfcfd; --dsw-alias-label-primary:#101828; --dsw-alias-label-secondary:#475467; --dsw-alias-label-tertiary:#667085; --dsw-alias-label-on-color:#fff; --dsw-alias-brand-primary:#4f46e5; --dsw-alias-border-l1:#e4e7ec; --dsw-alias-button-info-fill:#4f46e5; --dsw-alias-button-info-hover:#4338ca; --dsw-alias-state-success-primary:#067647; --dsw-alias-state-error-primary:#b42318; --dsw-alias-state-business-tertiary:#eef2ff; --dsw-alias-interactive-bg-hover:#f2f4f7; }
  html[data-theme="dark"] { --dsw-alias-bg-base:#171a21; --dsw-alias-bg-layer-1:#20242c; --dsw-alias-label-primary:#f2f4f7; --dsw-alias-label-secondary:#cbd5e1; --dsw-alias-label-tertiary:#9aa8bc; --dsw-alias-label-on-color:#0b1020; --dsw-alias-brand-primary:#b4c5ff; --dsw-alias-border-l1:#333a46; --dsw-alias-button-info-fill:#b4c5ff; --dsw-alias-button-info-hover:#9fb2ff; --dsw-alias-state-success-primary:#86efac; --dsw-alias-state-error-primary:#fca5a5; --dsw-alias-state-business-tertiary:#2c3444; --dsw-alias-interactive-bg-hover:#2a303b; }
  body { font: 14px -apple-system, sans-serif; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
  .fixture-root { padding: 16px; max-width: 820px; }
  .fixture-section { border: 1px solid var(--dsw-alias-label-tertiary); border-radius: 8px; padding: 16px; margin: 16px 0; }
  h2 { margin: 0 0 12px; font-size: 14px; }
  .fixture-composer { position: relative; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 8px; background: var(--dsw-alias-bg-layer-1); }
  .fixture-overlay-anchor { height: 0; position: absolute; inset: 0 0 auto; }
  .fixture-draft { width: 100%; height: 60px; }
  .fixture-toolbar { display: flex; justify-content: flex-end; }
</style></head>
<body><div id="root"></div>
<script src="/react.js"></script>
<script src="/react-dom-client.js"></script>
<script src="/react-dom.js"></script>
<script src="/fixture.js"></script>
<script src="/client.js"></script>
</body></html>`;

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  try {
    if (url.pathname === '/') { response.setHeader('Content-Type', 'text/html'); response.end(html); return; }
    if (url.pathname === '/react.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(readFileSync(reactGlobal)); return; }
    if (url.pathname === '/react-dom-client.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(readFileSync(resolve(work, 'react-dom-client.global.js'))); return; }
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
const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, colorScheme: 'light' });
const errors = [];
page.on('pageerror', error => errors.push(`pageerror: ${error.stack || error.message}`));
page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });

let checks = 0;
function check(value, label) { checks++; assert.ok(value, label); }
async function waitFor(fn, label, timeout = 5000) {
  const start = Date.now();
  for (;;) {
    if (await fn()) return;
    if (Date.now() - start > timeout) throw new Error(`timed out: ${label}`);
    await page.waitForTimeout(30);
  }
}
const resultText = () => page.locator('[data-dii-result]').innerText();
const draft = () => page.evaluate(() => window.__fixture.input.draft);

function chunked(text, pieces = 4) {
  const out = [];
  const step = Math.ceil(text.length / pieces);
  for (let i = 0; i < text.length; i += step) out.push({ type: 'delta', text: text.slice(i, i + step) });
  return [
    { type: 'meta', route: 'deepseek/deepseek-flash', mode: 'concise' },
    ...out,
    { type: 'usage', usage: { inputTokens: 120, outputTokens: 45, totalTokens: 165 } },
    { type: 'done', elapsedMs: 1234 },
  ];
}

try {
  await page.goto(url, { waitUntil: 'load' });
  assert.equal(await page.evaluate(() => window.__fixture.load()), true, 'plugin mounted');
  await page.waitForSelector('[data-dii-optimize]');

  // ---- registrations ----
  const regs = await page.evaluate(() => window.__fixture.draftState().registrations);
  check(regs.some(r => r.name === 'conversation.input.right' && r.id === 'intent-interpreter-optimize'), 'optimize button registered on input.right');
  check(regs.some(r => r.name === 'conversation.input.overlay' && r.id === 'intent-interpreter-optimize-panel'), 'optimizer panel registered on input.overlay');
  check(regs.some(r => r.name === 'settings.section' && r.id === 'intent-interpreter'), 'settings section registered');
  check(regs.some(r => r.name === 'conversation.composer.dock' && r.id === 'intent-interpreter'), 'dock registered');
  check((await page.locator('[data-dii-optimize]').count()) === 1, 'one optimize button rendered');
  // Install the scripted-event helper inside the page so evaluate() calls can use it.
  await page.evaluate(({ chunkedSrc }) => {
    // eslint-disable-next-line no-new-func
    window.__chunked = new Function(`return (${chunkedSrc})`)();
  }, { chunkedSrc: chunked.toString() });

  // ---- empty draft is disabled ----
  check(await page.locator('[data-dii-optimize]').isDisabled(), 'button disabled for empty draft');

  // ---- settings: models loaded, pickers rendered, save writes new ops ----
  await waitFor(async () => (await page.locator('[data-fixture="settings"] select').count()) >= 3, 'settings model pickers loaded');
  const settingsText = await page.locator('[data-fixture="settings"]').innerText();
  check(settingsText.includes('输入框提示词优化'), 'optimizer settings section visible');
  check(settingsText.includes('跟随当前会话模型'), 'follow-session option present');
  check((await page.locator('[data-fixture="settings"] input[type="checkbox"]').count()) === 2, 'two enable checkboxes');
  const modelOptions = await page.locator('[data-fixture="settings"] select').first().locator('option').allInnerTexts();
  check(modelOptions.some(t => t.includes('DeepSeek Flash')), 'model list includes DeepSeek Flash');
  check(modelOptions.some(t => t.includes('Fast')), 'model list includes second provider');

  // ---- optimize: streaming + replace via insertText + undo ----
  await page.evaluate(() => { window.__fixture.setInput({ draft: '帮我按类型整理桌面', occurrences: [] }); window.__fixture.resetLog(); });
  check(!(await page.locator('[data-dii-optimize]').isDisabled()), 'button enabled for a draft');
  await page.evaluate(() => window.__fixture.queueOptimize([{ ok: true, delayMs: 40, events: window.__chunked('请按类型整理桌面，并给出归类结果。') }]));
  await page.locator('[data-dii-optimize]').click();
  await waitFor(async () => (await page.locator('[data-dii-panel]').count()) === 1, 'panel opens');
  check(await page.evaluate(() => document.querySelector('[data-dii-panel]').parentElement === document.body), 'panel is portalled to document.body');
  await page.locator('[data-dii-panel] button', { hasText: '开始优化' }).click();
  await waitFor(async () => (await page.evaluate(() => window.__fixture.optimizeRequests.length)) === 1, 'optimize request sent');
  const request = await page.evaluate(() => window.__fixture.optimizeRequests[0]);
  check(request.method === 'POST' && request.body.draft === '帮我按类型整理桌面', 'request carries the draft');
  check(request.body.mode === 'auto' && request.body.language === 'auto', 'request carries auto mode and language');
  await waitFor(async () => (await resultText()).includes('请按类型整理桌面，并给出归类结果。'), 'streamed result rendered');
  await waitFor(async () => (await page.locator('[data-dii-panel] button', { hasText: '替换草稿' }).count()) === 1, 'replace button appears');
  check((await page.locator('[data-dii-panel]').innerText()).includes('deepseek/deepseek-flash'), 'meta shows the model route');
  check((await page.locator('[data-dii-panel]').innerText()).includes('120 + 45 = 165'), 'meta shows token usage');
  await page.locator('[data-dii-panel] button', { hasText: '替换草稿' }).click();
  await waitFor(async () => (await draft()) === '请按类型整理桌面，并给出归类结果。', 'draft replaced');
  const action = await page.evaluate(() => window.__fixture.inputActionsLog.find(a => a.op === 'insertText'));
  check(action && action.span && typeof action.span.draftRev === 'number', 'replace used insertText with a captured span');
  // Undo lives in the composer dock (outside the panel) right after replacement.
  await waitFor(async () => (await page.locator('[data-dii-undo] button').count()) === 1, 'undo affordance appears after replace');
  await page.locator('[data-dii-undo] button').click();
  await waitFor(async () => (await draft()) === '帮我按类型整理桌面', 'undo restores the original draft');
  const undoActions = await page.evaluate(() => window.__fixture.inputActionsLog.filter(a => a.op === 'setDraft'));
  check(undoActions.length === 1 && undoActions[0].text === '帮我按类型整理桌面', 'undo restored via setDraft');
  check((await page.locator('[data-dii-undo]').count()) === 0, 'undo affordance disappears after use');

  console.log('checks so far', checks, 'errors', errors.length);
  if (errors.length) throw new Error('browser errors: ' + errors.join('\n'));

  // (More checks are appended by the test script beyond this point.)
  await page.evaluate(() => { window.__fixture.setInput({ draft: '第一版内容' }); window.__fixture.resetLog(); });
  // mode + language selection and iterate instruction requirement
  await page.evaluate(() => window.__fixture.queueOptimize([{ ok: true, events: window.__chunked('迭代后的内容') }]));
  await page.locator('[data-dii-optimize]').click();
  await waitFor(async () => (await page.locator('[data-dii-panel]').count()) === 1, 'panel opens again');
  await page.locator('[data-dii-panel] select').nth(0).selectOption('iterate');
  await page.locator('[data-dii-panel] textarea').waitFor();
  check((await page.locator('[data-dii-panel]').innerText()).includes('修改要求'), 'iterate shows the change-note field');
  await page.locator('[data-dii-panel] button', { hasText: /开始优化|重新优化/ }).click();
  await waitFor(async () => (await page.locator('[data-dii-panel] [role="alert"]').count()) === 1, 'iterate without note shows an error');
  check((await page.locator('[data-dii-panel] [role="alert"]').innerText()).includes('修改要求'), 'error explains the missing change note');
  check((await page.evaluate(() => window.__fixture.optimizeRequests.length)) === 0, 'no request was made without a change note');
  await page.locator('[data-dii-panel] textarea').fill('再短一点');
  await page.locator('[data-dii-panel] select').nth(1).selectOption('en');
  await page.locator('[data-dii-panel] button', { hasText: /开始优化|重新优化/ }).click();
  await waitFor(async () => (await resultText()).includes('迭代后的内容'), 'iterate result streamed');
  const second = await page.evaluate(() => window.__fixture.optimizeRequests[0]);
  check(second.body.mode === 'iterate' && second.body.instruction === '再短一点' && second.body.language === 'en', 'iterate request carries mode, note and language');

  // conflict: draft changes while the result is displayed → no auto replace
  await page.evaluate(() => { window.__fixture.setInput({ draft: '冲突测试草稿 {{name}}' }); });
  await page.locator('[data-dii-panel] button', { hasText: '关闭' }).click();
  await page.evaluate(() => window.__fixture.queueOptimize([{ ok: true, events: window.__chunked('改写后的 {{name}} 提示词') }]));
  await page.locator('[data-dii-optimize]').click();
  await waitFor(async () => (await page.locator('[data-dii-panel]').count()) === 1, 'panel opens for conflict test');
  await page.locator('[data-dii-panel] select').nth(0).selectOption('concise');
  await page.locator('[data-dii-panel] button', { hasText: '开始优化' }).click();
  await waitFor(async () => (await resultText()).includes('改写后的 {{name}} 提示词'), 'conflict result streamed');
  await page.evaluate(() => window.__fixture.setInput({ draft: '我又改了几笔 {{name}}' }));
  await waitFor(async () => (await page.locator('[data-dii-panel]').innerText()).includes('生成期间草稿被改动过'), 'conflict warning shown');
  check((await page.locator('[data-dii-panel] button', { hasText: '替换草稿' }).count()) === 0, 'replace button hidden during conflict');
  check((await page.locator('[data-dii-panel] button', { hasText: '覆盖草稿' }).count()) === 1, 'overwrite button offered during conflict');
  await page.locator('[data-dii-panel] button', { hasText: '覆盖草稿' }).click();
  await waitFor(async () => (await draft()) === '改写后的 {{name}} 提示词', 'overwrite wrote the draft');
  const setDraftAction = await page.evaluate(() => window.__fixture.inputActionsLog.filter(a => a.op === 'setDraft').pop());
  check(setDraftAction && setDraftAction.text === '改写后的 {{name}} 提示词', 'overwrite used setDraft');

  // fidelity check: missing variable blocks writing back
  await page.evaluate(() => { window.__fixture.setInput({ draft: '保留 {{name}} 和 https://example.com/a' }); window.__fixture.resetLog(); });
  await page.evaluate(() => window.__fixture.queueOptimize([{ ok: true, events: window.__chunked('改好了，但是丢掉了变量') }]));
  await page.locator('[data-dii-optimize]').click();
  await waitFor(async () => (await page.locator('[data-dii-panel]').count()) === 1, 'panel opens for fidelity test');
  await page.locator('[data-dii-panel] select').nth(0).selectOption('concise');
  await page.locator('[data-dii-panel] button', { hasText: '开始优化' }).click();
  await waitFor(async () => (await resultText()).includes('改好了，但是丢掉了变量'), 'fidelity result streamed');
  check((await page.locator('[data-dii-panel]').innerText()).includes('未写回'), 'fidelity warning shown');
  check((await page.locator('[data-dii-panel] button', { hasText: '替换草稿' }).count()) === 0, 'no replace when a variable is lost');
  check((await page.locator('[data-dii-panel] button', { hasText: '复制' }).count()) === 1, 'copy still offered');
  await page.locator('[data-dii-panel] button', { hasText: '关闭' }).click();

  // @-reference draft: replace blocked, copy only
  await page.evaluate(() => {
    window.__fixture.setInput({ draft: '看看 @file.js 这个文件', occurrences: [{ from: 3, to: 11 }] });
    window.__fixture.queueOptimize([{ ok: true, events: window.__chunked('请审查 @file.js 这个文件') }]);
  });
  await page.locator('[data-dii-optimize]').click();
  await waitFor(async () => (await page.locator('[data-dii-panel]').count()) === 1, 'panel opens for refs test');
  check((await page.locator('[data-dii-panel]').innerText()).includes('@ 引用'), 'refs warning shown');
  await page.locator('[data-dii-panel] button', { hasText: '开始优化' }).click();
  await waitFor(async () => (await resultText()).includes('请审查 @file.js 这个文件'), 'refs result streamed');
  check((await page.locator('[data-dii-panel] button', { hasText: /替换草稿|覆盖草稿/ }).count()) === 0, 'replace blocked for @ reference drafts');
  check((await page.locator('[data-dii-panel] button', { hasText: '复制' }).count()) === 1, 'copy available for @ reference drafts');
  await page.locator('[data-dii-panel] button', { hasText: '关闭' }).click();

  // server-reported error (NO_MODEL as JSON)
  await page.evaluate(() => { window.__fixture.setInput({ draft: '再试一次', occurrences: [] }); window.__fixture.queueOptimize([{ ok: true, json: { ok: false, error: { code: 'NO_MODEL', message: 'no model' } } }]); });
  await page.locator('[data-dii-optimize]').click();
  await waitFor(async () => (await page.locator('[data-dii-panel]').count()) === 1, 'panel opens for error test');
  await page.locator('[data-dii-panel] button', { hasText: '开始优化' }).click();
  await waitFor(async () => (await page.locator('[data-dii-panel] [role="alert"]').count()) === 1, 'NO_MODEL error shown');
  check((await page.locator('[data-dii-panel] [role="alert"]').innerText()).includes('没有可用模型'), 'NO_MODEL message is human-readable');
  check((await draft()) === '再试一次', 'draft untouched after an error');
  await page.locator('[data-dii-panel] button', { hasText: '关闭' }).click();

  // dock: expandable brief card
  await page.locator('[data-dii-dock]').click();
  await page.waitForSelector('[data-dii-brief]');
  const cardText = await page.locator('[data-dii-brief]').innerText();
  check(cardText.includes('按类型整理桌面'), 'brief card shows intent');
  check(cardText.includes('不删除文件'), 'brief card shows inferred items');
  check(cardText.includes('验收标准') && cardText.includes('桌面文件已归类'), 'brief card shows acceptance');
  await page.locator('[data-dii-dock]').click();

  // locale switch updates labels
  await page.evaluate(() => window.__fixture.setLocale('en'));
  await waitFor(async () => (await page.locator('[data-dii-optimize]').innerText()).includes('Optimize'), 'English label after locale switch');
  check((await page.locator('[data-fixture="settings"]').innerText()).includes('Prompt optimizer in the composer'), 'English settings section');
  await page.evaluate(() => window.__fixture.setLocale('zh'));
  await waitFor(async () => (await page.locator('[data-dii-optimize]').innerText()).includes('优化'), 'Chinese label restored');

  // settings save includes optimizer fields
  await page.locator('[data-fixture="settings"] input[type="checkbox"]').nth(1).uncheck();
  await page.locator('[data-fixture="settings"] button', { hasText: '保存' }).click();
  await waitFor(async () => (await page.evaluate(() => window.__fixture.saves.length)) === 1, 'settings save recorded');
  const saved = await page.evaluate(() => window.__fixture.saves[0]);
  check(saved.ops.some(op => op.path[0] === 'optimizeEnabled' && op.value === false), 'save writes optimizeEnabled=false');
  check(saved.ops.some(op => op.path[0] === 'optimizeLanguage'), 'save writes optimizeLanguage');
  check(saved.ops.some(op => op.path[0] === 'optimizeProvider'), 'save writes optimizeProvider');
  check((await draft()) === '再试一次', 'saving settings does not touch the draft');

  // disabled by config hides the optimize button
  await waitFor(async () => await page.locator('[data-dii-optimize]').isDisabled(), 'button disabled when optimizeEnabled=false in config');

  check(errors.length === 0, `no console/page errors: ${errors.join(' | ')}`);

  // screenshots light/dark of composer with panel
  await page.evaluate(() => { window.__fixture.setConfig({ optimizeEnabled: true }); window.__fixture.setInput({ draft: '帮我写个周报', occurrences: [] }); });
  await waitFor(async () => !(await page.locator('[data-dii-optimize]').isDisabled()), 'button re-enabled');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  // Open the panel once more so the light screenshot shows the optimizer UI itself.
  await page.evaluate(() => { window.__fixture.queueOptimize([{ ok: true, events: window.__chunked('请写一份本周工作周报：包含本周完成事项、进行中事项、风险与阻塞、下周计划四部分，每部分用要点列出，语言简洁。') }]); });
  await page.locator('[data-dii-optimize]').click();
  await waitFor(async () => (await page.locator('[data-dii-panel]').count()) === 1, 'panel opens for light screenshot');
  await page.locator('[data-dii-panel] select').nth(0).selectOption('structured');
  await page.locator('[data-dii-panel] button', { hasText: /开始优化|重新优化/ }).click();
  await waitFor(async () => (await resultText()).includes('下周计划'), 'result rendered for screenshot');
  await page.screenshot({ path: resolve(artifacts, 'ui-light.png') });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(150);
  // Dark theme readability: key texts must actually use the token color (not the light default).
  const darkStyles = await page.evaluate(() => {
    const pick = sel => { const el = document.querySelector(sel); return el ? getComputedStyle(el).color : null; };
    return {
      title: pick('[data-fixture="settings"] h3'),
      label: pick('[data-fixture="settings"] .dii-row span'),
      hint: pick('[data-fixture="settings"] .dii-hint'),
      dock: pick('[data-dii-dock]'),
    };
  });
  function luminance(rgb) {
    const m = rgb.match(/\d+(?:\.\d+)?/g).map(Number);
    const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
  }
  for (const [key, color] of Object.entries(darkStyles)) {
    // Primary text must be clearly light; hint text is the design's tertiary tier and may be dimmer.
    const min = key === 'hint' ? 0.3 : 0.45;
    check(color && luminance(color) > min, `dark theme ${key} text is light (got ${color})`);
  }
  await page.screenshot({ path: resolve(artifacts, 'ui-dark.png') });

  console.log(`UI verification passed (${checks} checks). Screenshots in test/artifacts/.`);
} catch (error) {
  console.error('UI verification FAILED after', checks, 'checks:', error.message);
  if (errors.length) console.error('browser errors:', errors.join('\n'));
  await page.screenshot({ path: resolve(artifacts, 'ui-failure.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
