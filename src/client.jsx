/**
 * Browser half of dsh-intent-interpreter.
 *
 * Registers:
 *  1. `conversation.input.right` — a compact "✨ Optimize" button that rewrites
 *     the current draft into a clearer prompt (panel in `conversation.input.overlay`,
 *     portalled to document.body because the composer is a containing block).
 *     The result is never auto-sent; replacing the draft is the user's click.
 *  2. `conversation.composer.dock` — the latest intent-brief status, expandable
 *     into a card with every field (from the host `intentInterpreter` projection).
 *  3. `settings.section` — enable toggles, model pickers (from the host's model
 *     catalog route, fallback to free text), default output language.
 *
 * No credentials, no storage, no network beyond the same-origin host routes
 * `/api/intent-interpreter/optimize` and `/api/intent-interpreter/models`.
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { normalizeDockState, normalizeHostState, kindLabel, normalizeModelCatalog, routePairError } from './core.js';
import {
  validateOptimizeResult, createNdjsonParser, resolveOptimizeMode,
  OPTIMIZE_MODES, OPTIMIZE_LANGUAGES, OPTIMIZE_LIMITS, formatElapsedSeconds,
} from './optimize-core.js';

const NS = 'intent-interpreter';
const OPTIMIZE_ROUTE = '/api/intent-interpreter/optimize';
const MODELS_ROUTE = '/api/intent-interpreter/models';

const en = {
  'meta.title': 'Intent interpreter', 'meta.description': 'Turn plain-language requests into a reviewable structured brief, and polish drafts into clearer prompts before you send them.',
  'dock.title': 'Intent brief', 'dock.noResult': 'No brief yet', 'dock.okLabel': 'Brief ready', 'dock.fallbackLabel': 'Brief unavailable', 'dock.skippedLabel': 'Brief skipped',
  'dock.show': 'Show brief details', 'dock.hide': 'Hide brief details', 'dock.kind': 'Kind', 'dock.intent': 'Intent',
  'dock.explicit': 'Explicit', 'dock.inferred': 'Inferred', 'dock.unknowns': 'Unknowns', 'dock.acceptance': 'Acceptance', 'dock.ambiguities': 'Ambiguities',
  'dock.empty': 'None noted', 'dock.route': 'Model', 'dock.reason': 'Reason', 'dock.counts': 'Briefs {ok} · fallbacks {fallback}',
  'settings.title': 'Intent interpreter',
  'settings.enabled': 'Interpret plain-language messages',
  'settings.enabledHint': 'Adds one model-generated brief after each human message. The original is never changed.',
  'settings.provider': 'Provider',
  'settings.providerHint': 'Leave empty to follow the session current model.',
  'settings.model': 'Model',
  'settings.modelHint': 'Leave empty to follow the session current model.',
  'settings.cost': 'Each interpretation is an extra model call and consumes additional tokens.',
  'settings.optimizeTitle': 'Prompt optimizer in the composer',
  'settings.optimizeEnabled': 'Enable the ✨ Optimize button',
  'settings.optimizeEnabledHint': 'Only runs when you click the button. Your draft is never sent or stored by the optimizer.',
  'settings.optimizeModel': 'Optimizer model',
  'settings.followSession': 'Follow the session model',
  'settings.optimizeModelHint': 'Leave both empty to follow the model you picked in the composer.',
  'settings.optimizeLanguage': 'Default output language',
  'settings.langAuto': 'Match the draft language',
  'settings.langZh': 'Chinese', 'settings.langEn': 'English',
  'settings.optimizeCost': 'Optimizing is one extra model call; nothing changes in your draft until you click Replace.',
  'settings.loadingModels': 'Loading models…', 'settings.modelsUnavailable': 'Model list unavailable — type a provider and model instead.', 'settings.retryModels': 'Retry',
  'settings.save': 'Save', 'settings.saveFailed': 'Could not save settings.', 'settings.saved': 'Saved.', 'settings.writeError': 'Write error',
  'settings.manualProvider': 'Provider id', 'settings.manualModel': 'Model id',
  'opt.button': 'Optimize', 'opt.buttonTitle': 'Rewrite this draft into a clearer prompt (never auto-sends)',
  'opt.empty': 'Write something first, then optimize.',
  'opt.title': 'Prompt optimizer', 'opt.close': 'Close',
  'opt.modeLabel': 'Mode', 'opt.modeAuto': 'Auto', 'opt.modeConcise': 'Concise', 'opt.modeStructured': 'Structured', 'opt.modeExpand': 'Expand', 'opt.modeIterate': 'Iterate',
  'opt.languageLabel': 'Output language', 'opt.languageAuto': 'Match draft', 'opt.languageZh': '中文', 'opt.languageEn': 'English',
  'opt.instructionLabel': 'Change note (required for Iterate)', 'opt.instructionPlaceholder': 'e.g. make it shorter, add acceptance criteria…',
  'opt.instructionRequired': 'Iterate mode needs a change note.',
  'opt.generate': 'Optimize', 'opt.regenerate': 'Optimize again', 'opt.cancel': 'Cancel', 'opt.running': 'Optimizing…',
  'opt.resultLabel': 'Result', 'opt.placeholder': 'The rewritten prompt will stream here. Nothing is sent automatically.',
  'opt.editHint': 'You can edit the result before replacing your draft.',
  'opt.cancelled': 'Stopped. Partial text is kept for copying.',
  'opt.incomplete': 'The response ended before completion, so it was not written back. Try again.',
  'opt.protocolError': 'The optimizer returned a response that could not be read.',
  'opt.replaceFailed': 'The draft could not be replaced safely. Copy the result instead.',
  'opt.emptyResult': 'The model returned no usable text. Nothing was written back.',
  'opt.resultTooLong': 'The result exceeded the length limit. Nothing was written back.',
  'opt.retry': 'Retry',
  'opt.disabledHint': 'Prompt optimizer is turned off in settings.',
  'opt.busyHint': 'Wait for the current message to finish sending.',
  'opt.replace': 'Replace draft', 'opt.replaceHint': 'Writes the result into the composer. You still press Send yourself.',
  'opt.overwrite': 'Overwrite draft', 'opt.overwriteHint': 'The draft changed while optimizing. Overwrite it with this result.',
  'opt.copy': 'Copy', 'opt.copied': 'Copied', 'opt.copyFailed': 'Copy failed — select the text manually.',
  'opt.discard': 'Discard', 'opt.undo': 'Undo', 'opt.undoHint': 'Restore the draft from before the replacement.',
  'opt.applied': 'Draft replaced. Review it, then press Send yourself.',
  'opt.conflict': 'The draft changed while optimizing, so it was not replaced automatically.',
  'opt.refsBlocked': 'This draft contains @ references; replacing it would drop them. Copy the result instead.',
  'opt.fidelityBlocked': 'The result dropped something from your draft; it was not written back.',
  'opt.errorNoModel': 'No model is available. Pick one in the composer or in settings.',
  'opt.errorNoResponse': 'The optimizer route is unavailable. Update DSH or restart the app.',
  'opt.errorNetwork': 'Could not reach the optimizer. Is DSH still running?',
  'opt.error': 'Optimization failed',
  'opt.metaModel': 'Model', 'opt.metaTime': 'Time', 'opt.metaTokens': 'Tokens', 'opt.tokensNA': 'not reported',
  'opt.cacheRead': 'cache read', 'opt.cacheWrite': 'cache write',
  'opt.truncated': 'Truncated by the output limit', 'opt.stopped': 'Stopped',
  'opt.seconds': '{s}s',
  'settings.loading': 'Loading settings…',
  'settings.readOnly': 'Settings are read-only in this window.',
  'settings.halfRoute': 'Set both provider and model, or leave both empty.',
  'settings.currentModel': '{provider} / {model} (current)',
};

const zh = {
  'meta.title': '意图理解', 'meta.description': '把大白话请求转成可审阅的结构化任务单，并在发送前把草稿润色成更清楚的提示词。',
  'dock.title': '意图理解', 'dock.noResult': '暂无任务单', 'dock.okLabel': '任务单已生成', 'dock.fallbackLabel': '任务单未生成', 'dock.skippedLabel': '任务单已跳过',
  'dock.show': '展开任务单', 'dock.hide': '收起任务单', 'dock.kind': '类型', 'dock.intent': '目标',
  'dock.explicit': '明确要求', 'dock.inferred': '推断', 'dock.unknowns': '未知信息', 'dock.acceptance': '验收标准', 'dock.ambiguities': '歧义',
  'dock.empty': '无', 'dock.route': '模型', 'dock.reason': '原因', 'dock.counts': '已生成 {ok} · 回退 {fallback}',
  'settings.title': '意图理解',
  'settings.enabled': '理解大白话消息',
  'settings.enabledHint': '在每条人类消息后附加一条任务单。原始消息不会被改动。',
  'settings.provider': '提供方',
  'settings.providerHint': '留空则跟随当前会话模型。',
  'settings.model': '模型',
  'settings.modelHint': '留空则跟随当前会话模型。',
  'settings.cost': '每次理解都是一次额外模型调用，会消耗额外 token。',
  'settings.optimizeTitle': '输入框提示词优化',
  'settings.optimizeEnabled': '启用 ✨ 优化 按钮',
  'settings.optimizeEnabledHint': '只在你点击按钮时运行；优化器不会发送或保存你的草稿。',
  'settings.optimizeModel': '优化模型',
  'settings.followSession': '跟随当前会话模型',
  'settings.optimizeModelHint': '两项都留空则跟随输入框里选择的模型。',
  'settings.optimizeLanguage': '默认输出语言',
  'settings.langAuto': '跟随原文语言',
  'settings.langZh': '中文', 'settings.langEn': 'English',
  'settings.optimizeCost': '每次优化都是一次额外模型调用；点「替换草稿」之前，你的草稿不会被改动。',
  'settings.loadingModels': '正在加载模型…', 'settings.modelsUnavailable': '拿不到模型列表——可以直接填提供方和模型。', 'settings.retryModels': '重试',
  'settings.save': '保存', 'settings.saveFailed': '无法保存设置。', 'settings.saved': '已保存。', 'settings.writeError': '写入失败',
  'settings.manualProvider': '提供方 ID', 'settings.manualModel': '模型 ID',
  'opt.button': '优化', 'opt.buttonTitle': '把草稿改写成更清晰的提示词（不会自动发送）',
  'opt.empty': '先写点内容再优化。',
  'opt.title': '提示词优化', 'opt.close': '关闭',
  'opt.modeLabel': '模式', 'opt.modeAuto': '自动', 'opt.modeConcise': '精炼', 'opt.modeStructured': '结构化', 'opt.modeExpand': '展开', 'opt.modeIterate': '迭代',
  'opt.languageLabel': '输出语言', 'opt.languageAuto': '跟随原文', 'opt.languageZh': '中文', 'opt.languageEn': 'English',
  'opt.instructionLabel': '修改要求（迭代模式必填）', 'opt.instructionPlaceholder': '例如：再短一点、加上验收标准…',
  'opt.instructionRequired': '迭代模式需要先写「修改要求」。',
  'opt.generate': '开始优化', 'opt.regenerate': '重新优化', 'opt.cancel': '取消', 'opt.running': '优化中…',
  'opt.resultLabel': '结果', 'opt.placeholder': '改写后的提示词会流式显示在这里。不会自动发送。',
  'opt.editHint': '写回前可以直接修改结果。',
  'opt.cancelled': '已取消，保留已生成的部分文本。',
  'opt.incomplete': '响应没有正常结束，未写回。请重试。',
  'opt.protocolError': '优化接口返回了无法识别的响应。',
  'opt.replaceFailed': '无法安全替换草稿，请复制结果后手动替换。',
  'opt.emptyResult': '模型没有返回可用内容，未写回。',
  'opt.resultTooLong': '结果超过长度上限，未写回。',
  'opt.retry': '重试',
  'opt.disabledHint': '提示词优化已在设置里关闭。',
  'opt.busyHint': '请等待当前消息发送完成。',
  'opt.replace': '替换草稿', 'opt.replaceHint': '把结果写回输入框，你仍然自己按发送。',
  'opt.overwrite': '覆盖草稿', 'opt.overwriteHint': '生成期间草稿被改动过；用这个结果覆盖它。',
  'opt.copy': '复制', 'opt.copied': '已复制', 'opt.copyFailed': '复制失败——请手动选中文本复制。',
  'opt.discard': '丢弃', 'opt.undo': '撤销', 'opt.undoHint': '恢复到替换之前的草稿。',
  'opt.applied': '已替换草稿。检查无误后请自己按发送。',
  'opt.conflict': '生成期间草稿被改动过，因此没有自动替换。',
  'opt.refsBlocked': '草稿里有 @ 引用，替换会丢掉它们；请复制结果后手动替换。',
  'opt.fidelityBlocked': '结果丢掉了原稿里的内容，没有写回。',
  'opt.errorNoModel': '当前没有可用模型。请在输入框或设置里选择模型。',
  'opt.errorNoResponse': '优化接口不可用。请更新 DSH 或重启应用。',
  'opt.errorNetwork': '连不上优化接口。DSH 还在运行吗？',
  'opt.error': '优化失败',
  'opt.metaModel': '模型', 'opt.metaTime': '耗时', 'opt.metaTokens': 'Token', 'opt.tokensNA': '未报告',
  'opt.cacheRead': '缓存读取', 'opt.cacheWrite': '缓存写入',
  'opt.truncated': '结果被输出上限截断', 'opt.stopped': '已停止',
  'opt.seconds': '{s} 秒',
  'settings.loading': '正在读取设置…',
  'settings.readOnly': '当前窗口只能查看设置，无法保存。',
  'settings.halfRoute': '提供方和模型必须同时设置，或都留空。',
  'settings.currentModel': '{provider} / {model}（当前）',
};

export const inject = ['slots', 'locale', 'configForms'];

const CSS = `
.dii-root { display: flex; flex-direction: column; gap: 12px; max-width: 720px; padding: 8px; color: var(--dsw-alias-label-primary); background: transparent; }
.dii-root h3, .dii-root h4 { color: var(--dsw-alias-label-primary); }
.dii-root label, .dii-root span { color: inherit; }
.dii-root input[type="checkbox"] { accent-color: var(--dsw-alias-brand-primary); }
.dii-section { display: flex; flex-direction: column; gap: 8px; padding: 12px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.dii-section:first-of-type { border-top: 0; padding-top: 0; }
.dii-hint { font-size: 12px; color: var(--dsw-alias-label-tertiary); line-height: 1.5; }
.dii-root .dii-hint { color: var(--dsw-alias-label-tertiary); }
.dii-field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.dii-field input[type="text"], .dii-field select, .dii-field textarea { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; padding: 6px 8px; font: inherit; }
.dii-row { display: flex; gap: 8px; align-items: center; }
.dii-col { display: flex; flex-direction: column; gap: 6px; }
.dii-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dii-saved { font-size: 12px; color: var(--dsw-alias-state-success-primary); }
.dii-failed { font-size: 12px; color: var(--dsw-alias-state-error-primary); }
.dii-btn { font: inherit; font-size: 13px; border-radius: 6px; padding: 4px 10px; cursor: pointer; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); }
.dii-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dii-btn:disabled { opacity: .45; cursor: default; }
.dii-btn-primary { background: var(--dsw-alias-button-info-fill); color: var(--dsw-alias-label-on-color); border-color: transparent; }
.dii-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-info-hover); }

.dii-opt-wrap { display: inline-flex; }
.dii-opt-btn { display: inline-flex; align-items: center; gap: 4px; font: inherit; font-size: 12px; line-height: 20px; height: 28px; padding: 0 8px; border-radius: 6px; cursor: pointer; color: var(--dsw-alias-label-secondary); background: transparent; border: 1px solid transparent; white-space: nowrap; }
.dii-opt-btn:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dii-opt-btn:disabled { opacity: .45; cursor: default; }
.dii-panel-layer { position: fixed; z-index: 1200; display: flex; justify-content: center; padding: 0 12px; box-sizing: border-box; }
.dii-panel { width: min(640px, calc(100vw - 24px)); max-height: min(70vh, 560px); display: flex; flex-direction: column; border-radius: 12px; background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l1); box-shadow: var(--dsw-elevation-prominent, 0 8px 30px rgba(0,0,0,.25)); overflow: hidden; font-size: 13px; }
.dii-panel-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dii-panel-title { font-weight: 600; font-size: 13px; }
.dii-panel-close { margin-left: auto; }
.dii-panel-body { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; overflow: auto; }
.dii-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.dii-grid2 select { width: 100%; }
.dii-result { min-height: 96px; max-height: 220px; overflow: auto; white-space: pre-wrap; word-break: break-word; border-radius: 8px; padding: 8px 10px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); line-height: 1.55; }
.dii-result-edit { width: 100%; box-sizing: border-box; resize: vertical; font: inherit; color: var(--dsw-alias-label-primary); max-height: 260px; }
.dii-result-empty { color: var(--dsw-alias-label-tertiary); }
.dii-meta { display: flex; gap: 12px; flex-wrap: wrap; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dii-error { font-size: 12px; color: var(--dsw-alias-state-error-primary); line-height: 1.5; }
.dii-warn { font-size: 12px; color: var(--dsw-alias-state-warning-primary, var(--dsw-alias-label-secondary)); line-height: 1.5; }
.dii-ok { font-size: 12px; color: var(--dsw-alias-state-success-primary); }
.dii-mode-pill { font-size: 11px; padding: 0 6px; border-radius: 999px; background: var(--dsw-alias-state-business-tertiary, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-secondary); }
.dii-dock-wrap { display: inline-flex; flex-direction: column; align-items: center; gap: 4px; color: var(--dsw-alias-label-primary); }
.dii-dock { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); background: transparent; border: 0; padding: 0 4px; cursor: pointer; }
.dii-dock:hover { color: var(--dsw-alias-label-primary); }
.dii-dock-card { width: min(640px, calc(100vw - 48px)); border-radius: 10px; background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1)); border: 1px solid var(--dsw-alias-border-l1); padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; text-align: left; }
.dii-dock-row { display: flex; gap: 8px; font-size: 12px; line-height: 1.5; }
.dii-dock-label { flex: none; width: 84px; color: var(--dsw-alias-label-tertiary); }
.dii-dock-value { color: var(--dsw-alias-label-primary); white-space: pre-wrap; word-break: break-word; }
`;

// ---------------------------------------------------------------------------
// Shared per-session optimizer state
// ---------------------------------------------------------------------------

function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  return {
    get: () => state,
    set(patch) {
      const next = typeof patch === 'function' ? patch(state) : { ...state, ...patch };
      if (next === state) return;
      state = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

const IDLE = {
  open: false, status: 'idle', draft: '', mode: 'auto', language: 'auto', instruction: '',
  result: '', error: '', warning: '', route: '', resolvedMode: '', usage: null, elapsedMs: null,
  conflict: false, applied: false, refsBlocked: false, fidelityBlocked: false, copyState: '',
  anchor: null, span: null, draftRev: null, disabledByConfig: false, undo: null,
  sessionId: null, requestDraft: '', completed: false, cancelled: false, editing: false, model: null, startedAt: 0,
};

/** Subscribe to one primitive slice of the optimizer store (stable getSnapshot). */
function useStoreSlice(store, selector) {
  return React.useSyncExternalStore(store.subscribe, () => selector(store.get()), () => selector(store.get()));
}

function readPath(obj, path) {
  let cur = obj;
  for (const key of path) { if (cur == null) return undefined; cur = cur[key]; }
  return cur;
}

// ---------------------------------------------------------------------------
// Prompt optimizer: button + portalled panel
// ---------------------------------------------------------------------------

function OptimizerButton({ useInput, inputActions, useProjection, t, store, sessionId, disabled }) {
  // Narrow subscriptions: streaming deltas update the store result but must
  // not re-render this always-mounted button on every chunk.
  const draft = useInput(s => s?.draft ?? '');
  const phase = useInput(s => s?.phase ?? 'plain');
  const occurrenceCount = useInput(s => s?.occurrences?.length ?? 0);
  const quoteCount = useInput(s => s?.quotes?.length ?? 0);
  const hasClaim = useInput(s => Boolean(s?.claim));
  const modelSelection = typeof useProjection === 'function' ? useProjection('modelSelection') : undefined;
  const disabledByConfig = useStoreSlice(store, s => s.disabledByConfig);
  const busy = useStoreSlice(store, s => s.open && (s.status === 'preparing' || s.status === 'streaming'));
  const locked = disabled || disabledByConfig || !draft.trim() || phase !== 'plain' || busy;
  const selectedModel = modelSelection?.next ?? modelSelection?.lastUsed;
  const lockedHint = disabled ? t('opt.busyHint')
    : disabledByConfig ? t('opt.disabledHint')
      : !draft.trim() ? t('opt.empty')
        : phase !== 'plain' ? t('opt.busyHint') : t('opt.buttonTitle');
  const buttonRef = React.useRef(null);
  const openPanel = () => {
    if (locked) return;
    const state = store.get();
    const rect = buttonRef.current?.getBoundingClientRect?.();
    const anchor = rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, vw: window.innerWidth, vh: window.innerHeight } : null;
    let span = null;
    try { span = inputActions.captureInsertion(); } catch { span = null; }
    // captureInsertion() returns the live caret/selection in detect
    // coordinates, not the whole draft. Build a whole-draft span with the same
    // revision so insertText() replaces the complete prompt, and only when the
    // selection/occurrence set is plain text with no chips.
    const draftRev = span?.draftRev ?? null;
    const hasAtomicNodes = occurrenceCount > 0 || quoteCount > 0 || hasClaim;
    const wholeDraftSpan = draftRev !== null && !hasAtomicNodes
      ? { start: 0, end: draft.length, draftRev }
      : null;
    const defaultMode = state.mode || 'auto';
    store.set({
      ...IDLE, open: true, draft, disabledByConfig: state.disabledByConfig, mode: defaultMode, language: state.language || 'auto',
      instruction: state.instruction || '', anchor, span: wholeDraftSpan, draftRev: span?.draftRev ?? null,
      refsBlocked: occurrenceCount > 0 || quoteCount > 0 || hasClaim, sessionId, requestDraft: draft,
      model: selectedModel && typeof selectedModel.provider === 'string' && typeof selectedModel.model === 'string'
        ? { provider: selectedModel.provider, model: selectedModel.model } : null,
    });
  };
  return React.createElement('span', { className: 'dii-opt-wrap' },
    React.createElement('button', {
      type: 'button', ref: buttonRef, className: 'dii-opt-btn', disabled: locked,
      title: lockedHint, 'aria-label': t('opt.button'), 'data-dii-optimize': 'true',
      onMouseDown: event => event.preventDefault(),
      onClick: openPanel,
    }, `✨ ${t('opt.button')}`),
  );
}

function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(text).then(() => true, () => fallbackCopy(text));
    }
  } catch { /* fall through */ }
  return fallbackCopy(text);
}

function fallbackCopy(text) {
  try {
    const area = document.createElement('textarea');
    area.value = text; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.append(area); area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return Promise.resolve(ok);
  } catch { return Promise.resolve(false); }
}

function OptimizerPanel({ t, store, useInput, inputActions, sessionId }) {
  const state = useStoreSlice(store, s => s.open ? s : IDLE);
  // Only the pieces of composer state the panel actually depends on. A draft
  // edit re-renders the panel; unrelated input updates do not.
  const currentDraft = useInput(s => s?.draft ?? '');
  const currentDraftRev = useInput(s => s?.draftRev ?? null);
  const inputPhase = useInput(s => s?.phase ?? 'plain');
  const inputOccurrenceCount = useInput(s => s?.occurrences?.length ?? 0);
  const inputQuoteCount = useInput(s => s?.quotes?.length ?? 0);
  const inputHasClaim = useInput(s => Boolean(s?.claim));
  const activeRun = React.useRef(null);
  const requestSeq = React.useRef(0);
  const copyTimerRef = React.useRef(null);
  const [copied, setCopied] = React.useState(false);
  const [copyFailed, setCopyFailed] = React.useState(false);

  const invalidate = () => {
    const run = activeRun.current;
    activeRun.current = null;
    requestSeq.current += 1;
    run?.controller.abort();
    run?.cleanup(true);
    if (copyTimerRef.current !== null) { clearTimeout(copyTimerRef.current); copyTimerRef.current = null; }
    return run;
  };

  React.useLayoutEffect(() => () => {
    const ownsPanel = store.get().open && store.get().sessionId === sessionId;
    invalidate();
    if (ownsPanel) store.set(s => ({ ...IDLE, disabledByConfig: s.disabledByConfig, mode: s.mode, language: s.language, undo: s.undo, applied: s.applied }));
  }, [sessionId, store]);

  // A different session owns a different draft. Cancel any in-flight request
  // and close the panel instead of showing or writing back another session's
  // result into this composer.
  React.useLayoutEffect(() => {
    if (state.open && state.sessionId !== null && sessionId !== state.sessionId) {
      invalidate();
      store.set(s => ({ ...IDLE, disabledByConfig: s.disabledByConfig, mode: s.mode, language: s.language, undo: s.undo, applied: s.applied }));
    }
  }, [sessionId, state.open, state.sessionId, store]);

  if (!state.open) return null;
  const running = state.status === 'preparing' || state.status === 'streaming';
  const done = state.status === 'done';
  const errored = state.status === 'error';
  const resultValid = done && !state.fidelityBlocked && state.result.trim().length > 0;
  const hasRefs = inputOccurrenceCount > 0;
  // Quotes and a leading command chip also live as atomic nodes in the editor:
  // detect-coordinate spans do not match clipboard draft offsets for them, so
  // a whole-draft insertText replacement would corrupt the draft. Treat them
  // like references (copy only).
  const hasAtomicDraftNodes = inputQuoteCount > 0 || inputHasClaim;
  const refsBlocked = hasRefs || state.refsBlocked || hasAtomicDraftNodes;
  const draftChanged = state.draftRev !== null && (currentDraftRev !== state.draftRev || currentDraft !== state.draft);
  const sameSession = state.sessionId === null || sessionId === state.sessionId;
  const canReplace = resultValid && !refsBlocked && !draftChanged && inputPhase === 'plain' && sameSession && state.span !== null;
  const canOverwrite = resultValid && !refsBlocked && (draftChanged || state.conflict) && inputPhase === 'plain' && sameSession;

  const close = (keepMode = true, keepUndo = false) => {
    invalidate();
    setCopied(false);
    setCopyFailed(false);
    store.set(s => ({ ...IDLE, disabledByConfig: s.disabledByConfig, mode: s.mode, language: s.language, instruction: keepMode ? s.instruction : '',
      undo: keepUndo ? s.undo : null, applied: keepUndo ? s.applied : false }));
  };

  const parseError = body => {
    if (body?.error?.code === 'NO_MODEL') return t('opt.errorNoModel');
    if (body?.error?.message) return body.error.message;
    return t('opt.error');
  };

  const stopRun = () => {
    if (!activeRun.current) return;
    const stopped = invalidate();
    store.set({ status: 'error', error: t('opt.cancelled'), result: stopped.text, cancelled: true, completed: false, elapsedMs: Math.round(performance.now() - state.startedAt) });
  };

  const run = async () => {
    if (!state.draft.trim() || activeRun.current || !sameSession || !store.get().open) return;
    if (state.mode === 'iterate' && !state.instruction.trim()) {
      store.set({ error: t('opt.instructionRequired') });
      return;
    }
    const controller = new AbortController();
    invalidate();
    setCopied(false);
    setCopyFailed(false);
    let frame = null;
    let reader = null;
    const job = { controller, text: '', cleanup(cancel) {
      if (frame !== null) { cancelAnimationFrame(frame); frame = null; }
      if (!reader) return;
      const handle = reader;
      reader = null;
      if (cancel) { try { Promise.resolve(handle.cancel()).catch(() => {}); } catch { /* already closed */ } }
      try { handle.releaseLock(); } catch { /* already released */ }
    } };
    activeRun.current = job;
    const current = () => activeRun.current === job && !controller.signal.aborted && store.get().open && store.get().sessionId === state.sessionId;
    const startedAt = performance.now();
    store.set({ undo: null, status: 'preparing', result: '', error: '', warning: '', route: '', resolvedMode: '', usage: null, elapsedMs: null, conflict: false, applied: false, fidelityBlocked: false, copyState: '', completed: false, cancelled: false, editing: false, startedAt });
    let reachedEof = false;
    try {
      const response = await fetch(OPTIMIZE_ROUTE, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft: state.draft, mode: state.mode, language: state.language, instruction: state.instruction,
          ...(state.model ? { provider: state.model.provider, model: state.model.model } : {}),
        }),
        signal: controller.signal,
      });
      if (!current()) { try { Promise.resolve(response.body?.cancel()).catch(() => {}); } catch { /* late response */ } return; }
      if (!response.ok) {
        let message = t('opt.error');
        try { const body = await response.json(); message = parseError(body); } catch { /* not JSON */ }
        if (current()) store.set({ status: 'error', error: message });
        return;
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const body = await response.json().catch(() => null);
        if (current()) store.set({ status: 'error', error: parseError(body) });
        return;
      }
      if (!response.body || typeof response.body.getReader !== 'function') {
        store.set({ status: 'error', error: t('opt.errorNoResponse') });
        return;
      }
      store.set({ status: 'streaming' });
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let failure = '';
      let doneEvent = null;
      let usage = null;
      let protocolError = false;
      const parser = createNdjsonParser(event => {
        if (!current() || failure || protocolError) return;
        if (doneEvent !== null) { protocolError = true; return; }
        if (event.type === 'meta') store.set({ route: event.route ?? '', resolvedMode: event.mode ?? '' });
        else if (event.type === 'delta' && typeof event.text === 'string' && event.text.length) {
          if (job.text.length + event.text.length > OPTIMIZE_LIMITS.maxResultChars) { failure = t('opt.resultTooLong'); return; }
          job.text += event.text;
          if (frame === null) frame = requestAnimationFrame(() => {
            frame = null;
            if (current()) store.set({ result: job.text });
          });
        }
        else if (event.type === 'usage') { usage = event.usage ?? null; store.set({ usage }); }
        else if (event.type === 'done') { if (!failure) doneEvent = event; }
        else if (event.type === 'error') {
          if (event.code === 'NO_MODEL') failure = t('opt.errorNoModel');
          else if (event.code === 'ABORTED') failure = t('opt.stopped');
          else if (event.code === 'TIMEOUT') failure = event.message || t('opt.truncated');
          else failure = event.message ? `${t('opt.error')}: ${event.message}` : t('opt.error');
        }
        else if (event.type === 'protocol-error') protocolError = true;
      });
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (!current()) return;
        if (finished) { reachedEof = true; break; }
        parser.push(decoder.decode(value, { stream: true }));
        if (failure || protocolError) break;
      }
      if (reachedEof && current()) { parser.push(decoder.decode()); parser.end(); }
      if (!current()) return;
      const text = job.text;
      const elapsedMs = doneEvent?.elapsedMs ?? Math.round(performance.now() - startedAt);
      if (failure) { store.set({ status: 'error', error: failure, result: text, elapsedMs }); return; }
      if (protocolError) { store.set({ status: 'error', error: t('opt.protocolError'), result: text, elapsedMs }); return; }
      if (doneEvent === null) {
        // The response ended without a done event: keep any partial text for
        // copying, but never mark it complete or allow it to be written back.
        store.set({ status: 'error', error: t('opt.incomplete'), result: text, elapsedMs, completed: false });
        return;
      }
      // Validate fidelity against the draft that was actually optimized.
      const verdict = validateOptimizeResult(text, state.draft);
      if (verdict.code === 'EMPTY_RESULT' || verdict.code === 'RESULT_TOO_LONG') {
        store.set({ status: 'error', error: verdict.message === '模型没有返回内容。' ? t('opt.emptyResult') : verdict.message, result: '', elapsedMs, completed: false });
        return;
      }
      store.set({
        status: 'done', result: verdict.text || text, elapsedMs,
        usage, completed: true,
        ...(verdict.ok ? {} : { fidelityBlocked: true, warning: verdict.message || t('opt.fidelityBlocked') }),
      });
    } catch (error) {
      if (!current()) return;
      const cancelled = error?.name === 'AbortError';
      store.set({ status: 'error', error: t(cancelled ? 'opt.cancelled' : 'opt.errorNetwork'), result: job.text, cancelled, completed: false, elapsedMs: Math.round(performance.now() - startedAt) });
    } finally {
      if (activeRun.current === job) activeRun.current = null;
      job.cleanup(!reachedEof);
    }
  };

  const replaceDraft = () => {
    if (!canReplace) return;
    const verdict = validateOptimizeResult(state.result, currentDraft);
    if (!verdict.ok) {
      store.set({ fidelityBlocked: true, warning: verdict.message || t('opt.fidelityBlocked') });
      return;
    }
    try {
      const ok = inputActions.insertText(verdict.text, state.span);
      if (!ok) { store.set({ error: t('opt.replaceFailed'), conflict: true }); return; }
      store.set({ undo: { after: verdict.text, before: state.draft, at: Date.now(), sessionId: state.sessionId }, applied: true, conflict: false });
      close(false, true);
    } catch {
      store.set({ error: t('opt.replaceFailed'), conflict: true });
    }
  };

  const overwriteDraft = () => {
    if (!canOverwrite) return;
    // Overwrite would discard the *current* draft, so fidelity is judged
    // against that draft, not the older draft the request started from.
    const verdict = validateOptimizeResult(state.result, currentDraft);
    if (!verdict.ok) {
      store.set({ fidelityBlocked: true, warning: verdict.message || t('opt.fidelityBlocked') });
      return;
    }
    const before = currentDraft;
    try { inputActions.setDraft(verdict.text); } catch { store.set({ error: t('opt.replaceFailed') }); return; }
    store.set({ undo: { after: verdict.text, before, at: Date.now(), sessionId: state.sessionId }, applied: true, conflict: false });
    close(false, true);
  };

  const doCopy = async () => {
    const text = state.editing ? state.result : (state.result ?? '');
    const seq = ++requestSeq.current;
    const ok = await copyText(text);
    if (seq !== requestSeq.current || !store.get().open) return;
    setCopied(ok);
    setCopyFailed(!ok);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
      setCopyFailed(false);
    }, 1600);
  };

  const anchorStyle = (() => {
    const a = state.anchor;
    if (!a) return { left: 0, right: 0, bottom: 24 };
    const width = Math.min(640, a.vw - 24);
    const left = Math.max(12, Math.min(a.vw - 12 - width, (a.left + a.right) / 2 - width / 2));
    return { left, width, bottom: Math.max(12, a.vh - a.top + 8) };
  })();

  const option = (value, label) => React.createElement('option', { key: value, value }, label);

  return ReactDOM.createPortal(
    React.createElement('div', { className: 'dii-panel-layer', style: anchorStyle, 'data-dii-panel': 'true', role: 'dialog', 'aria-label': t('opt.title') },
      React.createElement('div', { className: 'dii-panel' },
        React.createElement('div', { className: 'dii-panel-head' },
          React.createElement('span', { className: 'dii-panel-title' }, `✨ ${t('opt.title')}`),
          React.createElement('span', { className: 'dii-mode-pill' }, t(`opt.mode${(state.mode !== 'auto' && state.mode !== '' ? state.mode : (state.resolvedMode || resolveOptimizeMode({ draft: state.draft, mode: state.mode }))).replace(/^./, c => c.toUpperCase())}`)),
          React.createElement('span', { className: 'dii-panel-close dii-actions' },
            React.createElement('button', { type: 'button', className: 'dii-btn', onClick: () => close() }, t('opt.close')),
          ),
        ),
        React.createElement('div', { className: 'dii-panel-body' },
          React.createElement('div', { className: 'dii-grid2' },
            React.createElement('label', { className: 'dii-field' }, React.createElement('span', null, t('opt.modeLabel')),
              React.createElement('select', { value: state.mode, disabled: running, onChange: e => store.set({ mode: e.target.value, error: '' }) },
                ...OPTIMIZE_MODES.map(m => option(m, t(`opt.mode${m.replace(/^./, c => c.toUpperCase())}`))),
              ),
            ),
            React.createElement('label', { className: 'dii-field' }, React.createElement('span', null, t('opt.languageLabel')),
              React.createElement('select', { value: state.language, disabled: running, onChange: e => store.set({ language: e.target.value }) },
                ...OPTIMIZE_LANGUAGES.map(l => option(l, t(`opt.language${l.replace(/^./, c => c.toUpperCase())}`))),
              ),
            ),
          ),
          (state.mode === 'iterate' || state.instruction) && React.createElement('label', { className: 'dii-field' },
            React.createElement('span', null, t('opt.instructionLabel')),
            React.createElement('textarea', { rows: 2, value: state.instruction, disabled: running, placeholder: t('opt.instructionPlaceholder'), maxLength: OPTIMIZE_LIMITS.maxInstructionChars, onChange: e => store.set({ instruction: e.target.value, error: '' }) }),
          ),
          done
            ? React.createElement('label', { className: 'dii-field' },
              React.createElement('span', { className: 'dii-hint' }, t('opt.editHint')),
              React.createElement('textarea', {
                className: 'dii-result dii-result-edit', value: state.result, rows: 8, spellCheck: false,
                'aria-label': t('opt.resultLabel'), 'data-dii-result': 'true',
                onChange: e => store.set({ result: e.target.value, fidelityBlocked: false, warning: '' }),
              }),
            )
            : React.createElement('div', { className: 'dii-result', 'aria-live': 'polite', 'data-dii-result': 'true' },
              state.result
                ? state.result
                : React.createElement('span', { className: 'dii-result-empty' }, running ? `${t('opt.running')}…` : t('opt.placeholder')),
            ),
          (state.route || state.elapsedMs !== null) && React.createElement('div', { className: 'dii-meta' },
            state.route && React.createElement('span', null, `${t('opt.metaModel')}: ${state.route}`),
            state.elapsedMs !== null && React.createElement('span', null, `${t('opt.metaTime')}: ${t('opt.seconds').replace('{s}', formatElapsedSeconds(state.elapsedMs))}`),
            state.usage && React.createElement('span', null, `${t('opt.metaTokens')}: ${state.usage.inputTokens ?? '?'} + ${state.usage.outputTokens ?? '?'} = ${state.usage.totalTokens ?? '?'}`),
            state.usage && state.usage.cacheReadTokens !== undefined && React.createElement('span', null, `${t('opt.cacheRead')}: ${state.usage.cacheReadTokens}`),
            state.usage && state.usage.cacheWriteTokens !== undefined && React.createElement('span', null, `${t('opt.cacheWrite')}: ${state.usage.cacheWriteTokens}`),
            !state.usage && done && React.createElement('span', null, `${t('opt.metaTokens')}: ${t('opt.tokensNA')}`),
          ),
          state.warning && React.createElement('div', { className: 'dii-warn' }, state.warning),
          state.error && React.createElement('div', { className: 'dii-error', role: 'alert' }, state.error),
          copyFailed && React.createElement('div', { className: 'dii-error', role: 'alert' }, t('opt.copyFailed')),
          draftChanged && done && !state.fidelityBlocked && React.createElement('div', { className: 'dii-warn' }, t('opt.conflict')),
          refsBlocked && React.createElement('div', { className: 'dii-warn' }, t('opt.refsBlocked')),
          React.createElement('div', { className: 'dii-actions' },
            running
              ? React.createElement('button', { type: 'button', className: 'dii-btn', onClick: stopRun }, t('opt.cancel'))
              : React.createElement('button', { type: 'button', className: 'dii-btn dii-btn-primary', disabled: !state.draft.trim(), onClick: run }, state.result ? t('opt.regenerate') : t('opt.generate')),
            resultValid && !refsBlocked && !draftChanged && React.createElement('button', { type: 'button', className: 'dii-btn dii-btn-primary', disabled: !canReplace, title: !sameSession ? t('opt.replaceFailed') : state.span === null ? t('opt.replaceFailed') : t('opt.replaceHint'), onClick: replaceDraft }, t('opt.replace')),
            resultValid && !refsBlocked && draftChanged && React.createElement('button', { type: 'button', className: 'dii-btn dii-btn-primary', disabled: !canOverwrite, title: t('opt.overwriteHint'), onClick: overwriteDraft }, t('opt.overwrite')),
            state.result && !running && React.createElement('button', { type: 'button', className: 'dii-btn', onClick: doCopy }, copied ? t('opt.copied') : t('opt.copy')),
            React.createElement('button', { type: 'button', className: 'dii-btn', disabled: running, onClick: () => close() }, t('opt.discard')),
          ),
        ),
      ),
    ),
    document.body,
  );
}

// Persistent undo affordance after a replacement: lives in the composer dock so
// it survives the panel closing, and disappears once the draft moves on.
function OptimizerDock({ t, store, useInput, inputActions, sessionId }) {
  const undo = useStoreSlice(store, s => s.undo);
  const inputDraft = useInput(s => s?.draft ?? '');
  const inputPhase = useInput(s => s?.phase ?? 'plain');
  // Expire the undo entry after the window even if nothing else re-renders.
  React.useEffect(() => {
    if (!undo) return undefined;
    const timer = setTimeout(() => { if (store.get().undo === undo) store.set({ undo: null, applied: false }); }, Math.max(0, OPTIMIZE_LIMITS.undoWindowMs - (Date.now() - undo.at)));
    return () => clearTimeout(timer);
  }, [undo, store]);
  if (!undo) return null;
  if (Date.now() - undo.at > OPTIMIZE_LIMITS.undoWindowMs) return null;
  // An undo entry belongs to the session whose draft was replaced. Never offer
  // it in another session even when both drafts happen to contain the same text.
  if (undo.sessionId !== undefined && sessionId !== undefined && undo.sessionId !== sessionId) return null;
  if (inputDraft !== undo.after) return null;
  const canRestore = inputPhase === 'plain';
  const restore = () => {
    if (!canRestore) return;
    try { inputActions.setDraft(undo.before); } catch { /* ignore */ }
    store.set({ undo: null, applied: false });
  };
  return React.createElement('span', { className: 'dii-dock-wrap', 'data-dii-undo': 'true' },
    React.createElement('span', { className: 'dii-ok' }, t('opt.applied')),
    React.createElement('button', { type: 'button', className: 'dii-btn', disabled: !canRestore, title: canRestore ? undefined : t('opt.busyHint'), onClick: restore }, `↩ ${t('opt.undo')}`),
  );
}

// ---------------------------------------------------------------------------
// Settings section
// ---------------------------------------------------------------------------

function SettingsSection({ hooks, t, saveSettings: saveSettingsProp }) {
  const [saved, setSaved] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [state, setState] = React.useState(null);
  const [formMeta, setFormMeta] = React.useState({ status: 'loading', writable: false, revision: null });
  const [models, setModels] = React.useState({ loading: true, groups: [], failed: false });
  const [modelsReload, setModelsReload] = React.useState(0);
  React.useEffect(() => {
    if (!hooks?.hostState) return;
    const read = () => {
      const snapshot = hooks.hostState.getSnapshot();
      setState(snapshot?.value ?? null);
      setFormMeta({ status: snapshot?.status ?? 'loading', writable: snapshot?.writable === true, revision: snapshot?.revision ?? null });
    };
    const dispose = hooks.hostState.subscribe(read);
    read();
    return dispose;
  }, [hooks?.hostState]);
  React.useEffect(() => {
    let alive = true;
    if (modelsReload > 0) setModels(m => ({ ...m, loading: true, failed: false }));
    fetch(MODELS_ROUTE, { credentials: 'same-origin', cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(body => { if (alive) setModels({ loading: false, groups: normalizeModelCatalog(body)?.groups ?? [], failed: !body }); })
      .catch(() => { if (alive) setModels({ loading: false, groups: [], failed: true }); });
    return () => { alive = false; };
  }, [modelsReload]);
  const initial = normalizeHostState(state) ?? { enabled: true, provider: '', model: '', optimizeEnabled: true, optimizeProvider: '', optimizeModel: '', optimizeLanguage: 'auto' };
  const [enabled, setEnabled] = React.useState(initial.enabled);
  const [provider, setProvider] = React.useState(initial.provider);
  const [model, setModel] = React.useState(initial.model);
  const [optimizeEnabled, setOptimizeEnabled] = React.useState(initial.optimizeEnabled !== false);
  const [optimizeProvider, setOptimizeProvider] = React.useState(initial.optimizeProvider || '');
  const [optimizeModel, setOptimizeModel] = React.useState(initial.optimizeModel || '');
  const [optimizeLanguage, setOptimizeLanguage] = React.useState(initial.optimizeLanguage || 'auto');
  const [dirty, setDirty] = React.useState(false);
  const [fieldError, setFieldError] = React.useState('');
  React.useEffect(() => {
    const n = normalizeHostState(state);
    if (n && !dirty) {
      setEnabled(n.enabled); setProvider(n.provider); setModel(n.model);
      setOptimizeEnabled(n.optimizeEnabled !== false);
      setOptimizeProvider(n.optimizeProvider || ''); setOptimizeModel(n.optimizeModel || '');
      setOptimizeLanguage(n.optimizeLanguage || 'auto');
    }
  }, [state, dirty]);
  const save = async () => {
    if (routePairError(provider, model) || routePairError(optimizeProvider, optimizeModel)) {
      setSaved(null);
      setFieldError(t('settings.halfRoute'));
      return;
    }
    setFieldError('');
    setBusy(true);
    setSaved(null);
    try {
      const ops = [
        { op: 'set', path: ['enabled'], value: enabled },
        { op: 'set', path: ['provider'], value: provider.trim() },
        { op: 'set', path: ['model'], value: model.trim() },
        { op: 'set', path: ['optimizeEnabled'], value: optimizeEnabled },
        { op: 'set', path: ['optimizeProvider'], value: optimizeProvider.trim() },
        { op: 'set', path: ['optimizeModel'], value: optimizeModel.trim() },
        { op: 'set', path: ['optimizeLanguage'], value: optimizeLanguage },
      ];
      // DSH merges a slot's inject() result into the component props, so the
      // save action arrives as a top-level prop; older fixtures put it under
      // `hooks`. Accept both so one real loader shape never breaks saving.
      const saveSettings = saveSettingsProp ?? hooks.saveSettings;
      if (typeof saveSettings !== 'function') throw new Error('saveSettings unavailable');
      const ok = await saveSettings(ops, formMeta.revision ?? initial.revision ?? undefined);
      setSaved(ok ? 'saved' : 'saveFailed');
      if (ok) setDirty(false);
    } catch {
      setSaved('saveFailed');
    } finally {
      setBusy(false);
    }
  };
  const markDirty = () => { setDirty(true); setSaved(null); setFieldError(''); };

  // A model picker: "follow" (both empty) + every provider/model group. When the
  // catalog is unavailable, fall back to two free-text inputs so the section
  // still works.
  const pickerValue = (p, m) => `${p}\u0000${m}`;
  const renderPicker = (label, hint, p, m, setP, setM) => {
    if (models.loading) return React.createElement('span', { className: 'dii-hint' }, t('settings.loadingModels'));
    if (models.failed || models.groups.length === 0) {
      return React.createElement(React.Fragment, null,
        React.createElement('span', { className: 'dii-hint' }, t('settings.modelsUnavailable')),
        models.failed && React.createElement('button', {
          type: 'button', className: 'dii-btn', 'data-dii-retry': 'true',
          onClick: () => setModelsReload(n => n + 1),
        }, t('settings.retryModels')),
        React.createElement('div', { className: 'dii-grid2' },
          React.createElement('label', { className: 'dii-field' }, React.createElement('span', null, t('settings.manualProvider')),
            React.createElement('input', { type: 'text', value: p, disabled: formMeta.status === 'loading' || (formMeta.status === 'ready' && !formMeta.writable), onChange: e => { setP(e.target.value); markDirty(); } })),
          React.createElement('label', { className: 'dii-field' }, React.createElement('span', null, t('settings.manualModel')),
            React.createElement('input', { type: 'text', value: m, disabled: formMeta.status === 'loading' || (formMeta.status === 'ready' && !formMeta.writable), onChange: e => { setM(e.target.value); markDirty(); } })),
        ),
      );
    }
    const current = p && m ? pickerValue(p, m) : '';
    const known = models.groups.some(group => group.id === p && (group.models ?? []).some(entry => entry.id === m));
    const stale = p && m && !known;
    return React.createElement('label', { className: 'dii-field' }, React.createElement('span', null, label),
      React.createElement('select', {
        value: current, 'aria-label': label,
        onChange: e => {
          const value = e.target.value;
          if (!value) { setP(''); setM(''); markDirty(); return; }
          const [np, nm] = value.split('\u0000');
          setP(np); setM(nm); markDirty();
        },
      },
        React.createElement('option', { value: '' }, t('settings.followSession')),
        stale && React.createElement('option', { value: current }, t('settings.currentModel', { provider: p, model: m })),
        ...models.groups.flatMap(group => (group.models ?? []).map(entry =>
          React.createElement('option', { key: `${group.id}\u0000${entry.id}`, value: pickerValue(group.id, entry.id) }, `${group.name || group.id} / ${entry.name || entry.id}`))),
      ),
      React.createElement('span', { className: 'dii-hint' }, hint),
    );
  };

  return React.createElement('div', { className: 'dii-root' },
    React.createElement('h3', { style: { margin: 0 } }, t('settings.title')),
    formMeta.status === 'loading' && React.createElement('span', { className: 'dii-hint' }, t('settings.loading')),
    formMeta.status === 'ready' && !formMeta.writable && React.createElement('span', { className: 'dii-hint' }, t('settings.readOnly')),
    React.createElement('div', { className: 'dii-section' },
      React.createElement('label', { className: 'dii-row' },
        React.createElement('input', { type: 'checkbox', checked: enabled, disabled: formMeta.status === 'loading' || (formMeta.status === 'ready' && !formMeta.writable), onChange: e => { setEnabled(e.target.checked); markDirty(); } }),
        React.createElement('span', null, t('settings.enabled')),
      ),
      React.createElement('span', { className: 'dii-hint' }, t('settings.enabledHint')),
      renderPicker(t('settings.provider'), t('settings.modelHint'), provider, model, setProvider, setModel),
      React.createElement('span', { className: 'dii-hint' }, t('settings.cost')),
    ),
    React.createElement('div', { className: 'dii-section' },
      React.createElement('h4', { style: { margin: 0, fontSize: 13 } }, t('settings.optimizeTitle')),
      React.createElement('label', { className: 'dii-row' },
        React.createElement('input', { type: 'checkbox', checked: optimizeEnabled, disabled: formMeta.status === 'loading' || (formMeta.status === 'ready' && !formMeta.writable), onChange: e => { setOptimizeEnabled(e.target.checked); markDirty(); } }),
        React.createElement('span', null, t('settings.optimizeEnabled')),
      ),
      React.createElement('span', { className: 'dii-hint' }, t('settings.optimizeEnabledHint')),
      renderPicker(t('settings.optimizeModel'), t('settings.optimizeModelHint'), optimizeProvider, optimizeModel, setOptimizeProvider, setOptimizeModel),
      React.createElement('label', { className: 'dii-field' }, React.createElement('span', null, t('settings.optimizeLanguage')),
        React.createElement('select', { value: optimizeLanguage, disabled: formMeta.status === 'loading' || (formMeta.status === 'ready' && !formMeta.writable), 'aria-label': t('settings.optimizeLanguage'), onChange: e => { setOptimizeLanguage(e.target.value); markDirty(); } },
          React.createElement('option', { value: 'auto' }, t('settings.langAuto')),
          React.createElement('option', { value: 'zh' }, t('settings.langZh')),
          React.createElement('option', { value: 'en' }, t('settings.langEn')),
        ),
      ),
      React.createElement('span', { className: 'dii-hint' }, t('settings.optimizeCost')),
    ),
    React.createElement('div', { className: 'dii-actions' },
      React.createElement('button', { type: 'button', className: 'dii-btn dii-btn-primary', disabled: busy || formMeta.status === 'loading' || (formMeta.status === 'ready' && !formMeta.writable), onClick: save }, t('settings.save')),
      saved && React.createElement('span', { className: saved === 'saved' ? 'dii-saved' : 'dii-failed' }, t(saved === 'saved' ? 'settings.saved' : 'settings.saveFailed')),
      fieldError && React.createElement('span', { className: 'dii-failed', role: 'alert' }, fieldError),
    ),
  );
}

// ---------------------------------------------------------------------------
// Intent brief dock (expandable card)
// ---------------------------------------------------------------------------

const DOCK_FIELDS = [['explicit', 'dock.explicit'], ['inferred', 'dock.inferred'], ['unknowns', 'dock.unknowns'], ['acceptance', 'dock.acceptance'], ['ambiguities', 'dock.ambiguities']];

function DockEntry({ useProjection, t }) {
  const raw = typeof useProjection === 'function' ? useProjection('intentInterpreter') : undefined;
  const state = normalizeDockState(raw);
  const [open, setOpen] = React.useState(false);
  if (state === null) return null;
  const latest = state.latest;
  const label = latest.status === 'ok' ? `${t('dock.okLabel')} · ${kindLabel(latest.kind)}`
    : latest.status === 'fallback' ? t('dock.fallbackLabel') : t('dock.skippedLabel');
  const card = React.createElement('div', { className: 'dii-dock-card', 'data-dii-brief': 'true' },
    latest.status === 'ok' && React.createElement('div', { className: 'dii-dock-row' },
      React.createElement('span', { className: 'dii-dock-label' }, t('dock.intent')),
      React.createElement('span', { className: 'dii-dock-value' }, latest.intent || t('dock.empty')),
    ),
    latest.status === 'ok' && DOCK_FIELDS.map(([field, key]) => React.createElement('div', { className: 'dii-dock-row', key: field },
      React.createElement('span', { className: 'dii-dock-label' }, t(key)),
      React.createElement('span', { className: 'dii-dock-value' }, latest[field]?.length ? latest[field].join('\n• ') : t('dock.empty')),
    )),
    latest.status === 'ok' && latest.route && React.createElement('div', { className: 'dii-dock-row' },
      React.createElement('span', { className: 'dii-dock-label' }, t('dock.route')),
      React.createElement('span', { className: 'dii-dock-value' }, latest.route),
    ),
    latest.status !== 'ok' && latest.reason && React.createElement('div', { className: 'dii-dock-row' },
      React.createElement('span', { className: 'dii-dock-label' }, t('dock.reason')),
      React.createElement('span', { className: 'dii-dock-value' }, latest.reason),
    ),
    React.createElement('div', { className: 'dii-dock-row' },
      React.createElement('span', { className: 'dii-dock-label' }, t('dock.title')),
      React.createElement('span', { className: 'dii-dock-value' }, t('dock.counts').replace('{ok}', String(state.okCount)).replace('{fallback}', String(state.fallbackCount))),
    ),
  );
  return React.createElement('div', { className: 'dii-dock-wrap' },
    React.createElement('button', {
      type: 'button', className: 'dii-dock', 'aria-expanded': open, title: latest.status === 'ok' ? latest.intent : (latest.reason || ''), 'data-dii-dock': 'true',
      onMouseDown: event => event.preventDefault(),
      onClick: () => setOpen(v => !v),
    }, `${label} ${open ? '▾' : '▸'}`),
    open && card,
  );
}

// ---------------------------------------------------------------------------
// Plugin apply
// ---------------------------------------------------------------------------

export function apply(ctx) {
  const t = ctx.locale.bind(NS);
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'intent-interpreter: dictionaries');
  ctx.effect(() => {
    if (typeof document === 'undefined' || !document.head) return () => {};
    const tag = document.createElement('style');
    tag.dataset.diiStyles = 'true';
    tag.textContent = CSS;
    document.head.append(tag);
    return () => { tag.remove(); };
  }, 'intent-interpreter: styles');

  // One shared store per plugin instance; the panel and button live in the same
  // Session's composer, so the single store always describes the visible draft.
  const store = createStore({ ...IDLE });

  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'intent-interpreter-optimize',
    order: 50,
    label: () => t('opt.title'),
    inject: () => ({ t, store }),
  }, OptimizerButton));

  ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
    name: 'conversation.input.overlay',
    id: 'intent-interpreter-optimize-panel',
    order: 60,
    label: () => t('opt.title'),
    inject: () => ({ t, store }),
  }, OptimizerPanel));

  // Settings section: read host config + write via configForms (configEditor).
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'intent-interpreter',
    order: 40,
    label: () => t('settings.title'),
    inject: () => {
      const form = ctx.configForms.get('intent-interpreter');
      return {
        t,
        hooks: {
          hostState: {
            getSnapshot: () => form.getSnapshot() ?? null,
            subscribe: listener => form.subscribe(listener),
          },
        },
        saveSettings: async (ops, revision) => form.mutate(ops, revision),
      };
    },
  }, SettingsSection));

  // Composer dock: latest brief status from the host projection.
  ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock',
    id: 'intent-interpreter',
    order: 40,
    label: () => t('dock.title'),
    inject: () => ({ t }),
  }, DockEntry));

  // Undo affordance for a draft replacement; survives the panel closing.
  ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock',
    id: 'intent-interpreter-undo',
    order: 41,
    label: () => t('opt.undo'),
    inject: () => ({ t, store }),
  }, OptimizerDock));

  // Expire the undo entry when the draft stops matching the applied result.
  ctx.effect(() => () => {}, 'intent-interpreter: optimizer undo lifecycle');

  // Expose the optimizer button's disabled state helper for the host config:
  // the button also hides itself when the optimizer is switched off in settings.
  ctx.effect(() => {
    let disposed = false;
    const form = ctx.configForms.get('intent-interpreter');
    const applyDisabled = () => {
      if (disposed) return;
      try {
        const value = form.getSnapshot().value;
        store.set({ disabledByConfig: value?.optimizeEnabled === false });
      } catch { /* form not ready yet */ }
    };
    applyDisabled();
    const unsubscribe = form.subscribe(applyDisabled);
    return () => { disposed = true; try { unsubscribe?.(); } catch { /* ignore */ } };
  }, 'intent-interpreter: optimizer enabled state');
}
