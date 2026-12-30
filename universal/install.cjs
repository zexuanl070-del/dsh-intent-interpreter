#!/usr/bin/env node
/**
 * Install the intent-interpreter hook into local AI CLI clients.
 *
 * Usage:
 *   node install.js --target codex|claude|cursor|gemini|opencode|all
 *                 --base https://api.deepseek.com/v1 --model deepseek-chat [--key sk-...]
 *                 [--config]  (write ~/.intent-interpreter.json instead of inline env)
 *                 [--print]   (show what would be written; do not modify files)
 *
 * Supported targets and what "install" means for each:
 *   codex    -> ~/.codex/hooks.json        (native UserPromptSubmit hook)
 *   claude   -> ~/.claude/settings.json    (native UserPromptSubmit hook in "hooks")
 *   gemini   -> ~/.gemini/settings.json    (native hook contract, same JSON shape)
 *   cursor   -> ~/.cursor/hooks.json       (UserPromptSubmit hook contract)
 *   opencode -> ~/.config/opencode/plugins/intent-interpreter.js  (plugin file; needs its own loader)
 *
 * The installer MERGES into existing files (never clobbers other hooks or
 * settings) and prints a diff summary. It never stores credentials in the
 * repo; keys go to env or the user's own config file with 0600 perms.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK_SCRIPT = path.resolve(__dirname, 'hooks', 'user-prompt-submit.cjs');
/** Shared config path; override with INTENT_CONFIG (e.g. isolated tests/CI). */
const CONFIG_PATH = process.env.INTENT_CONFIG || path.join(os.homedir(), '.intent-interpreter.json');

function parseArgs(argv) {
  const out = { targets: [], base: '', model: '', key: '', timeout: '', config: false, print: false, dry: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target') { out.targets = String(argv[++i] || '').split(',').map(s => s.trim()).filter(Boolean); }
    else if (a === '--base') out.base = String(argv[++i] || '');
    else if (a === '--model') out.model = String(argv[++i] || '');
    else if (a === '--key') out.key = String(argv[++i] || '');
    else if (a === '--timeout') out.timeout = String(argv[++i] || '');
    else if (a === '--config') out.config = true;
    else if (a === '--print') out.print = true;
    else if (a === '--dry') out.dry = true;
  }
  return out;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function writeJson(file, data, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode });
  fs.renameSync(tmp, file);
}

/** The hook command string: node + script path (quoted for spaces). */
function hookCommand() {
  return `node ${JSON.stringify(HOOK_SCRIPT)}`;
}

/** Claude Code / Codex / Gemini / Cursor all accept a UserPromptSubmit hook in this shape. */
function userPromptSubmitEntry() {
  return {
    matcher: '',
    hooks: [{ type: 'command', command: hookCommand(), timeout: 30 }],
  };
}

function mergeHooksFile(file, existingKey) {
  const data = readJson(file) || {};
  // Codex: { "hooks": { "UserPromptSubmit": [ ... ] } }
  // Claude/Gemini/Cursor settings: "hooks": { "UserPromptSubmit": [ ... ] } too.
  const hooks = data[existingKey] || data.hooks || {};
  const list = Array.isArray(hooks.UserPromptSubmit) ? hooks.UserPromptSubmit : [];
  const exists = list.some(group => (group.hooks || []).some(h => String(h.command || '').includes('user-prompt-submit.cjs')));
  if (!exists) list.push(userPromptSubmitEntry());
  hooks.UserPromptSubmit = list;
  data[existingKey] = hooks;
  return { file, data, changed: !exists };
}

function install(target, opts) {
  const home = os.homedir();
  if (target === 'codex') {
    // Respect CODEX_HOME so an isolated/CI environment never touches ~/.codex.
    const codexHome = process.env.CODEX_HOME || path.join(home, '.codex');
    return mergeHooksFile(path.join(codexHome, 'hooks.json'), 'hooks');
  }
  if (target === 'claude') {
    // Claude Code reads hooks from settings.json (project or user scope).
    const file = path.join(home, '.claude', 'settings.json');
    const data = readJson(file) || {};
    const hooks = data.hooks || {};
    const list = Array.isArray(hooks.UserPromptSubmit) ? hooks.UserPromptSubmit : [];
    const exists = list.some(group => (group.hooks || []).some(h => String(h.command || '').includes('user-prompt-submit.cjs')));
    if (!exists) list.push(userPromptSubmitEntry());
    hooks.UserPromptSubmit = list;
    data.hooks = hooks;
    return { file, data, changed: !exists };
  }
  if (target === 'gemini') {
    return mergeHooksFile(path.join(home, '.gemini', 'settings.json'), 'hooks');
  }
  if (target === 'cursor') {
    return mergeHooksFile(path.join(home, '.cursor', 'hooks.json'), 'hooks');
  }
  if (target === 'opencode') {
    // OpenCode (sst/opencode) uses plugins under ~/.config/opencode/. Write a
    // small plugin that proxies the same hook script on user-message events.
    const file = path.join(home, '.config', 'opencode', 'plugins', 'intent-interpreter.js');
    const exists = fs.existsSync(file);
    const content = `// intent-interpreter plugin for OpenCode (user-installed)\n// Delegates to the shared hook script; enable via OpenCode plugins config.\nimport { spawnSync } from 'node:child_process';\nexport default async function intentInterpreter({ client }) {\n  client.on?.('message', async ({ text }) => {\n    const r = spawnSync('node', [${JSON.stringify(HOOK_SCRIPT)}], { input: JSON.stringify({ prompt: text || '' }), encoding: 'utf8' });\n    const out = r.stdout ? JSON.parse(r.stdout) : null;\n    return out?.hookSpecificOutput?.additionalContext || '';\n  });\n}\n`;
    return { file, text: content, changed: !exists };
  }
  throw new Error(`unknown target: ${target}`);
}

function writeConfig(opts) {
  const cfg = {
    apiBase: opts.base || '', model: opts.model || '',
    ...(opts.key ? { apiKey: opts.key } : {}),
    ...(opts.timeout ? { timeoutMs: Number(opts.timeout) } : {}),
  };
  if (opts.print) { return { file: CONFIG_PATH, cfg, changed: false, preview: true }; }
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  const tmp = `${CONFIG_PATH}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, CONFIG_PATH);
  return { file: CONFIG_PATH, cfg, changed: true };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const targets = opts.targets.length ? opts.targets : ['all'];
  if (targets.includes('all')) targets.splice(0, targets.length, 'codex', 'claude', 'gemini', 'cursor', 'opencode');
  if (!opts.base || !opts.model) {
    console.error('Usage: node install.js --target codex,claude --base https://api.example.com/v1 --model <model> [--key <key>] [--config] [--print]');
    process.exitCode = 2;
    return;
  }
  const writes = [];
  // Pure preview (`--print`) must never write anything, including the config.
  const previewOnly = opts.print || opts.dry;
  const cfgResult = writeConfig({ ...opts, print: previewOnly });
  if (!cfgResult.preview) writes.push(`config -> ${cfgResult.file}`);
  for (const target of targets) {
    try {
      const r = install(target, opts);
      if (previewOnly) { writes.push(`[dry] ${target} -> ${r.file} (${r.changed ? 'add' : 'already present'})`); continue; }
      if (r.text !== undefined) {
        fs.mkdirSync(path.dirname(r.file), { recursive: true });
        if (!r.changed) writes.push(`${target}: already present (${r.file})`);
        else { fs.writeFileSync(r.file, r.text, 'utf8'); writes.push(`${target}: plugin -> ${r.file}`); }
        continue;
      }
      if (r.changed) { writeJson(r.file, r.data); writes.push(`${target}: hook -> ${r.file}`); }
      else writes.push(`${target}: already present (${r.file})`);
    } catch (error) {
      writes.push(`${target}: skipped (${error?.message || error})`);
    }
  }
  console.log(writes.join('\n'));
  if (opts.print) console.log(`config preview: ${JSON.stringify(cfgResult.cfg).replace(/"apiKey":"[^"]+"/, '"apiKey":"***"')}`);
  console.log('Done. Restart the AI client (or open a new session) to pick up the hook.');
}

if (require.main === module) main();
module.exports = { parseArgs, mergeHooksFile, install, userPromptSubmitEntry, writeConfig };
