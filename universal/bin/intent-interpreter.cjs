#!/usr/bin/env node
/**
 * CLI entry for the standalone npm package `intent-interpreter-universal`.
 *
 *   npx intent-interpreter-universal install --target claude \
 *       --base https://api.deepseek.com/v1 --model deepseek-chat [--key sk-...]
 */
'use strict';

const args = process.argv.slice(2);
const first = args[0];

function brief(text) {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  if (!text.trim()) {
    console.error('Usage: intent-interpreter brief "<request>"');
    process.exitCode = 2;
    return;
  }
  // Same config resolution as the hook: env wins, file fills the gaps.
  const cfgPath = process.env.INTENT_CONFIG || path.join(os.homedir(), '.intent-interpreter.json');
  try {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (!process.env.INTENT_API_BASE && cfg.apiBase) process.env.INTENT_API_BASE = cfg.apiBase;
    if (!process.env.INTENT_MODEL && cfg.model) process.env.INTENT_MODEL = cfg.model;
    if (!process.env.INTENT_API_KEY && cfg.apiKey) process.env.INTENT_API_KEY = cfg.apiKey;
    if (!process.env.INTENT_TIMEOUT_MS && cfg.timeoutMs) process.env.INTENT_TIMEOUT_MS = String(cfg.timeoutMs);
  } catch { /* env-only mode */ }
  const { interpret } = require('../lib/refine.cjs');
  interpret(text).then((r) => {
    if (r && r.text) process.stdout.write(r.text + '\n');
    else if (r && r.debug && process.env.INTENT_DEBUG === '1') process.stderr.write(`intent-interpreter: ${r.debug}\n`);
  }).catch(() => {});
}

function help() {
  console.log([
    'intent-interpreter — structured intent briefs for any AI CLI',
    '',
    'Usage:',
    '  intent-interpreter install --target <codex,claude,gemini,cursor,opencode,all> \\',
    '      --base <openai-compatible-url> --model <model> [--key <key>] [--timeout <ms>] [--print]',
    '  intent-interpreter brief "<request>"',
    '',
    'Examples:',
    '  intent-interpreter install --target claude --base https://api.deepseek.com/v1 --model deepseek-chat',
    '  intent-interpreter install --target codex --base https://api.deepseek.com/v1 --model deepseek-chat --print',
    '',
    'Options:',
    '  --target   comma-separated clients, or "all" (default)',
    '  --base     OpenAI-compatible API base URL (required)',
    '  --model    model name (required)',
    '  --key      API key; stored only in the local config file (0600)',
    '  --timeout  hook request timeout in ms (default 20000)',
    '  --print    preview only: never writes config, runtime, or client hooks',
    '',
    'Environment:',
    '  INTENT_CONFIG  override ~/.intent-interpreter.json',
    '  INTENT_HOME    override runtime directory (~/.intent-interpreter)',
    '  CODEX_HOME     Codex config home used by --target codex',
  ].join('\n'));
}

if (!args.length || first === '--help' || first === '-h' || first === 'help') {
  help();
  process.exit(0);
}
if (first === '--version' || first === '-v') {
  console.log(require('../package.json').version);
  process.exit(0);
}
if (first === 'brief') {
  brief(args.slice(1).join(' '));
} else {
  if (first === 'install') args.shift();
  const { run } = require('../install.cjs');
  run(args);
}
