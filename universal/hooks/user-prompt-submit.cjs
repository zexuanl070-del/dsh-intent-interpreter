#!/usr/bin/env node
/**
 * Universal hook runner: reads one hook event JSON from stdin and writes
 * hookSpecificOutput JSON to stdout. Works with Claude Code, Codex, and any
 * client that follows the same UserPromptSubmit hook contract.
 *
 * Reads config from env (INTENT_API_BASE / INTENT_API_KEY / INTENT_MODEL) or
 * from ~/.intent-interpreter.json ({"apiBase":"...","apiKey":"...","model":"..."}).
 * Never throws, never blocks the host turn, prints nothing on failure.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('../lib/refine.cjs');

async function main() {
  let input = '';
  try { for await (const chunk of process.stdin) input += chunk; } catch { return; }
  let payload;
  try { payload = JSON.parse(input); } catch { return; }
  const prompt = payload?.prompt ?? payload?.user_prompt ?? payload?.message ?? '';
  if (typeof prompt !== 'string' || !prompt.trim()) return;

  // Load config file if env not set.
  const cfgPath = process.env.INTENT_CONFIG || path.join(os.homedir(), '.intent-interpreter.json');
  if (!process.env.INTENT_API_BASE || !process.env.INTENT_MODEL) {
    try {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (!process.env.INTENT_API_BASE && cfg.apiBase) process.env.INTENT_API_BASE = cfg.apiBase;
      if (!process.env.INTENT_MODEL && cfg.model) process.env.INTENT_MODEL = cfg.model;
      if (!process.env.INTENT_API_KEY && cfg.apiKey) process.env.INTENT_API_KEY = cfg.apiKey;
      if (!process.env.INTENT_TIMEOUT_MS && cfg.timeoutMs) process.env.INTENT_TIMEOUT_MS = String(cfg.timeoutMs);
      if (!process.env.INTENT_DISABLED && cfg.disabled) process.env.INTENT_DISABLED = '1';
    } catch { /* no config file: env-only mode */ }
  }

  const result = await core.interpret(prompt);
  if (result && result.debug && process.env.INTENT_DEBUG === '1') {
    process.stderr.write(`intent-interpreter: ${result.debug}\n`);
  }
  if (result && result.text) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: result.text },
    }));
  }
}

main().catch(() => {}).finally(() => { process.exitCode = 0; });
