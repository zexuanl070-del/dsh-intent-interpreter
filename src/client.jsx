/**
 * Browser half of dsh-intent-interpreter.
 *
 * Registers:
 *  1. a settings.section with the enable toggle and auxiliary provider/model,
 *     whose writes go through the host's configEditor (via ctx.configForms).
 *  2. a composer.dock entry showing the latest per-session brief status from
 *     the host projection `intentInterpreter`.
 *
 * No credentials, network, storage or DOM side effects beyond the two slots.
 */
import * as React from 'react';
import { normalizeDockState, normalizeHostState, kindLabel } from './core.js';

const NS = 'intent-interpreter';

const en = {
  'meta.title': 'Intent interpreter', 'meta.description': 'Turn plain-language requests into a reviewable structured brief.',
  'dock.title': 'Intent brief', 'dock.noResult': 'No brief yet', 'dock.okLabel': 'Brief ready', 'dock.fallbackLabel': 'Brief unavailable', 'dock.skippedLabel': 'Brief skipped',
  'settings.title': 'Intent interpreter',
  'settings.enabled': 'Interpret plain-language messages',
  'settings.enabledHint': 'Adds one model-generated brief after each human message. The original is never changed.',
  'settings.provider': 'Provider',
  'settings.providerHint': 'Leave empty to follow the session current model.',
  'settings.model': 'Model',
  'settings.modelHint': 'Leave empty to follow the session current model.',
  'settings.cost': 'Each interpretation is an extra model call and consumes additional tokens.',
  'settings.save': 'Save', 'settings.saveFailed': 'Could not save settings.', 'settings.saved': 'Saved.', 'settings.writeError': 'Write error',
};

const zh = {
  'meta.title': '意图理解', 'meta.description': '把大白话请求转成可审阅的结构化任务单。',
  'dock.title': '意图理解', 'dock.noResult': '暂无任务单', 'dock.okLabel': '任务单已生成', 'dock.fallbackLabel': '任务单未生成', 'dock.skippedLabel': '任务单已跳过',
  'settings.title': '意图理解',
  'settings.enabled': '理解大白话消息',
  'settings.enabledHint': '在每条人类消息后附加一条任务单。原始消息不会被改动。',
  'settings.provider': '提供方',
  'settings.providerHint': '留空则跟随当前会话模型。',
  'settings.model': '模型',
  'settings.modelHint': '留空则跟随当前会话模型。',
  'settings.cost': '每次理解都是一次额外模型调用，会消耗额外 token。',
  'settings.save': '保存', 'settings.saveFailed': '无法保存设置。', 'settings.saved': '已保存。', 'settings.writeError': '写入失败',
};

export const inject = ['slots', 'locale', 'configForms'];

const FIELDS = ['enabled', 'provider', 'model'];

function DockEntry({ useProjection, t }) {
  const raw = typeof useProjection === 'function' ? useProjection('intentInterpreter') : undefined;
  const state = normalizeDockState(raw);
  if (state === null) return null;
  const latest = state.latest;
  if (latest.status === 'ok') {
    return React.createElement('span', { className: 'dii-dock', title: latest.intent }, `${t('dock.okLabel')} · ${kindLabel(latest.kind)}`);
  }
  if (latest.status === 'fallback') {
    return React.createElement('span', { className: 'dii-dock', title: latest.reason || '' }, t('dock.fallbackLabel'));
  }
  return React.createElement('span', { className: 'dii-dock' }, t('dock.skippedLabel'));
}

const cssText = `
.dii-root { display: flex; flex-direction: column; gap: 12px; max-width: 720px; padding: 8px; color: var(--dsw-alias-label-primary); }
.dii-hint { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dii-field { display: flex; flex-direction: column; gap: 4px; }
.dii-field input[type="text"] { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; padding: 6px 8px; }
.dii-row { display: flex; gap: 8px; align-items: center; }
.dii-dock { color: var(--dsw-alias-label-secondary); }
.dii-actions { display: flex; gap: 8px; align-items: center; }
.dii-saved { font-size: 12px; color: var(--dsw-alias-state-success-primary); }
.dii-failed { font-size: 12px; color: var(--dsw-alias-state-error-primary); }
`;

function SettingsSection({ hooks, t }) {
  const [saved, setSaved] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [state, setState] = React.useState(null);
  React.useEffect(() => {
    if (!hooks?.hostState) return;
    const read = () => setState(hooks.hostState.getSnapshot());
    const dispose = hooks.hostState.subscribe(read);
    read();
    return dispose;
  }, [hooks?.hostState]);
  const initial = normalizeHostState(state) ?? { enabled: true, provider: '', model: '' };
  const [enabled, setEnabled] = React.useState(initial.enabled);
  const [provider, setProvider] = React.useState(initial.provider);
  const [model, setModel] = React.useState(initial.model);
  React.useEffect(() => {
    const n = normalizeHostState(state);
    if (n) {
      setEnabled(n.enabled);
      setProvider(n.provider);
      setModel(n.model);
    }
  }, [state]);
  const save = async () => {
    setBusy(true);
    setSaved(null);
    try {
      const ops = [
        { op: 'set', path: ['enabled'], value: enabled },
        { op: 'set', path: ['provider'], value: provider.trim() },
        { op: 'set', path: ['model'], value: model.trim() },
      ];
      const ok = await hooks.saveSettings(ops, initial.revision);
      setSaved(ok ? 'saved' : 'saveFailed');
    } catch {
      setSaved('saveFailed');
    } finally {
      setBusy(false);
    }
  };
  return React.createElement('div', { className: 'dii-root' },
    React.createElement('h3', { style: { margin: 0 } }, t('settings.title')),
    React.createElement('label', { className: 'dii-row' },
      React.createElement('input', { type: 'checkbox', checked: enabled, onChange: e => setEnabled(e.target.checked) }),
      React.createElement('span', {}, t('settings.enabled')),
    ),
    React.createElement('span', { className: 'dii-hint' }, t('settings.enabledHint')),
    React.createElement('label', { className: 'dii-field' },
      React.createElement('span', {}, t('settings.provider')),
      React.createElement('input', { type: 'text', value: provider, placeholder: t('settings.providerHint'), onChange: e => setProvider(e.target.value) }),
    ),
    React.createElement('label', { className: 'dii-field' },
      React.createElement('span', {}, t('settings.model')),
      React.createElement('input', { type: 'text', value: model, placeholder: t('settings.modelHint'), onChange: e => setModel(e.target.value) }),
    ),
    React.createElement('span', { className: 'dii-hint' }, t('settings.cost')),
    React.createElement('div', { className: 'dii-actions' },
      React.createElement('button', { type: 'button', disabled: busy, onClick: save }, t('settings.save')),
      saved && React.createElement('span', { className: saved === 'saved' ? 'dii-saved' : 'dii-failed' }, t(saved === 'saved' ? 'settings.saved' : 'settings.saveFailed')),
    ),
  );
}

export function apply(ctx) {
  const t = ctx.locale.bind(NS);
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'intent-interpreter: dictionaries');
  ctx.effect(() => {
    if (typeof document === 'undefined' || !document.head) return () => {};
    const tag = document.createElement('style');
    tag.dataset.diiStyles = 'true';
    tag.textContent = cssText;
    document.head.append(tag);
    return () => { tag.remove(); };
  }, 'intent-interpreter: styles');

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
            getSnapshot: () => form.getSnapshot().value ?? null,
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
}
