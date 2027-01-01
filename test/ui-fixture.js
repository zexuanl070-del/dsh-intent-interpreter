/**
 * Minimal, in-memory DSH 0.4.0 contract fixture for dsh-intent-interpreter's
 * browser half. Stands in for slots (composer input.right / input.overlay /
 * composer.dock / settings.section), locale, configForms, useInput and
 * inputActions. Real React 19 is supplied by the test. Nothing touches a DSH
 * profile and no real network is used: fetch is intercepted for the two
 * intent-interpreter routes.
 */
(function () {
  'use strict';
  const React = window.React;
  const ReactDOM = window.ReactDOM;
  const h = React.createElement;
  window.__ModuleLoader__ = { load(record) { window.__plugin = record; } };

  const fixture = {
    locale: 'zh',
    config: {
      enabled: true, provider: '', model: '',
      optimizeEnabled: true, optimizeProvider: '', optimizeModel: '', optimizeLanguage: 'auto',
    },
    registrations: [],
    disposers: [],
    localeSubscribers: new Set(),
    configSubscribers: new Set(),
    saves: [],
    root: null,
    pluginExports: null,
    // Composer input state (mirrors InputState from DSH 0.4.0).
    input: { draft: '', draftRev: 1, phase: 'plain', occurrences: [], quotes: [], claim: undefined, attachmentIds: [], queue: [] },
    // Real DSH modelSelection projection: next is the pending selection,
    // lastUsed the selection from the latest recorded request.
    modelSelection: { next: { provider: 'deepseek', model: 'deepseek-flash' }, lastUsed: { provider: 'deepseek', model: 'deepseek-flash' } },
    sessionId: 'session-a',
    sessionSubscribers: new Set(),
    projectionSubscribers: new Set(),
    configForm: { status: 'ready', writable: true },
    inputSubscribers: new Set(),
    inputActionsLog: [],
    applyAttempts: [],
    // Scripted optimize responses for fetch mock: array of {ok, status, json?, chunks?, delayMs?}.
    optimizeQueue: [],
    optimizeRequests: [],
    failModels: false,
    modelsBody: {
      ok: true, current: { provider: 'deepseek', model: 'deepseek-flash' },
      optimizer: { enabled: true, provider: '', model: '', language: 'auto' },
      groups: [
        { provider: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }, { id: 'deepseek-pro', name: 'DeepSeek Pro' }] },
        { provider: 'test', name: 'Test', models: [{ id: 'fast', name: 'Fast' }] },
      ],
    },
  };

  // ---------- input state store ----------
  function setInput(patch) {
    const next = { ...fixture.input, ...patch };
    if (patch.draft !== undefined && patch.draft !== fixture.input.draft) {
      fixture.input.draftRev = (patch.draftRev !== undefined ? patch.draftRev : fixture.input.draftRev + 1);
      next.draftRev = fixture.input.draftRev;
    }
    fixture.input = next;
    for (const listener of [...fixture.inputSubscribers]) listener();
  }
  const inputActions = {
    // Real DSH returns the live caret/selection as { start, end, draftRev } in
    // detect coordinates. A collapsed caret at the end of the draft must NOT
    // be mistaken for a whole-draft replacement span.
    captureInsertion() {
      const at = fixture.input.draft.length;
      return { start: at, end: at, draftRev: fixture.input.draftRev };
    },
    insertText(text, span) {
      fixture.inputActionsLog.push({ op: 'insertText', text, span });
      if (!span || span.draftRev !== fixture.input.draftRev) return false;
      if (fixture.input.phase !== 'plain') return false;
      if (!Number.isInteger(span.start) || !Number.isInteger(span.end) || span.start < 0 || span.end < span.start || span.end > fixture.input.draft.length) return false;
      const next = fixture.input.draft.slice(0, span.start) + text + fixture.input.draft.slice(span.end);
      setInput({ draft: next });
      return true;
    },
    setDraft(text) {
      fixture.inputActionsLog.push({ op: 'setDraft', text });
      setInput({ draft: text });
    },
    submit() { fixture.inputActionsLog.push({ op: 'submit' }); },
  };
  const useInput = selector => React.useSyncExternalStore(
    listener => { fixture.inputSubscribers.add(listener); return () => fixture.inputSubscribers.delete(listener); },
    () => selector ? selector(fixture.input) : fixture.input,
    () => selector ? selector(fixture.input) : fixture.input,
  );

  // ---------- locale ----------
  const en = {}, zh = {};
  const localeService = {
    getSnapshot: () => ({ active: fixture.locale }),
    subscribe: listener => { fixture.localeSubscribers.add(listener); return () => fixture.localeSubscribers.delete(listener); },
    bind: ns => (key) => {
      const dict = fixture.locale === 'en' ? en : zh;
      return dict[key] ?? key;
    },
    register: (ns, dicts) => {
      for (const [lang, dict] of Object.entries(dicts)) {
        if (lang === 'zh') Object.assign(zh, dict);
        if (lang === 'en') Object.assign(en, dict);
      }
      return () => {};
    },
    setActive(id) { fixture.locale = id; fixture.localeSubscribers.forEach(listener => listener()); },
  };

  // ---------- slots ----------
  const slots = {
    inject(key, callback) {
      const dispose = callback();
      if (typeof dispose === 'function') fixture.disposers.push(dispose);
      return dispose;
    },
    register(options, Component) {
      fixture.registrations.push({ name: options.name, id: options.id ?? options.key, component: Component, options });
      return () => {};
    },
  };

  // ---------- configForms ----------
  const configForms = {
    get(ns) {
      const form = {
        getSnapshot: () => ({ value: { ...fixture.config }, revision: 1, status: fixture.configForm.status, writable: fixture.configForm.writable }),
        subscribe: listener => { fixture.configSubscribers.add(listener); return () => fixture.configSubscribers.delete(listener); },
        mutate: async (ops, revision) => {
          fixture.saves.push({ ops, revision });
          for (const op of ops) if (op.op === 'set') fixture.config[op.path[0]] = op.value;
          fixture.configSubscribers.forEach(listener => listener());
          return true;
        },
      };
      return form;
    },
  };

  // ---------- fetch mock: only the two plugin routes ----------
  const encoder = new TextEncoder();
  function streamFrom(events, delayMs) {
    return new ReadableStream({
      async start(controller) {
        const sleep = ms => new Promise(r => setTimeout(r, ms));
        if (delayMs) await sleep(delayMs);
        for (const event of events) { controller.enqueue(encoder.encode(JSON.stringify(event) + '\n')); if (delayMs) await sleep(10); }
        controller.close();
      },
    });
  }
  function hangingStream(events) {
    return new ReadableStream({
      start(controller) {
        for (const event of events) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
        // Never closes: lets tests exercise Cancel/Close/session-switch aborts.
      },
    });
  }
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.includes('/api/intent-interpreter/optimize')) {
      fixture.optimizeRequests.push({ url: target, method: init.method || 'GET', headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
      const scripted = fixture.optimizeQueue.shift() || { ok: false, status: 500, json: { ok: false, error: { code: 'INTERNAL', message: 'no scripted response' } } };
      if (scripted.promise) await scripted.promise;
      if (scripted.response) return scripted.response;
      if (!scripted.ok) return new Response(JSON.stringify(scripted.json ?? {}), { status: scripted.status ?? 500, headers: { 'content-type': 'application/json' } });
      if (scripted.json) return new Response(JSON.stringify(scripted.json), { status: 200, headers: { 'content-type': 'application/json' } });
      if (scripted.hang) return new Response(hangingStream(scripted.events ?? []), { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
      return new Response(streamFrom(scripted.events ?? [], scripted.delayMs ?? 0), { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
    }
    if (target.includes('/api/intent-interpreter/models')) {
      if (fixture.failModels) throw new Error('network down');
      return new Response(JSON.stringify(fixture.modelsBody), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (scriptedUnknown(target)) return new Response('not found', { status: 404 });
    return originalFetch(url, init);
  };
  function scriptedUnknown() { return true; }

  const ctx = {
    effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') fixture.disposers.push(cleanup); return cleanup; },
    locale: localeService,
    slots,
    configForms,
    remote: {},
    inject: () => {},
  };

  function makeHarness() {
    return function Harness() {
      React.useSyncExternalStore(
        listener => localeService.subscribe(listener),
        () => fixture.locale, () => fixture.locale,
      );
      React.useSyncExternalStore(
        listener => { fixture.sessionSubscribers.add(listener); return () => fixture.sessionSubscribers.delete(listener); },
        () => fixture.sessionId, () => fixture.sessionId,
      );
      const t = key => (fixture.locale === 'en' ? en : zh)[key] ?? key;
      const section = fixture.registrations.find(r => r.name === 'settings.section');
      const docks = fixture.registrations.filter(r => r.name === 'conversation.composer.dock');
      const right = fixture.registrations.find(r => r.name === 'conversation.input.right');
      const overlay = fixture.registrations.find(r => r.name === 'conversation.input.overlay');
      // Real useProjection(key, selector?) is a subscription hook over the
      // session projection store, not a one-shot read.
      const useProjection = (key, selector) => React.useSyncExternalStore(
        listener => { fixture.projectionSubscribers.add(listener); return () => fixture.projectionSubscribers.delete(listener); },
        () => {
          const value = key === 'modelSelection' ? fixture.modelSelection : key === 'intentInterpreter' ? fixture.projection : undefined;
          return typeof selector === 'function' ? selector(value) : value;
        },
        () => {
          const value = key === 'modelSelection' ? fixture.modelSelection : key === 'intentInterpreter' ? fixture.projection : undefined;
          return typeof selector === 'function' ? selector(value) : value;
        },
      );
      // DSH merges a slot registration's inject() result into the component props.
      const injected = (r, extra = {}) => ({ ...(typeof r.options.inject === 'function' ? r.options.inject() : {}), ...extra });
      // (DSH flattens a slot's inject() result into component props, exactly as above.)
      return h('div', { className: 'fixture-root' },
        section && h('section', { className: 'fixture-section', 'data-fixture': 'settings' },
          h('h2', null, 'Settings'),
          h(section.component, injected(section, { t })),
        ),
        h('section', { className: 'fixture-section', 'data-fixture': 'dock' },
          h('h2', null, 'Dock'),
          ...docks.map((dock, i) => h(React.Fragment, { key: dock.id || i },
            dock.id === 'intent-interpreter-undo'
              ? h(dock.component, injected(dock, { t, useInput, inputActions, sessionId: fixture.sessionId }))
              : h(dock.component, injected(dock, { t, useProjection, sessionId: fixture.sessionId })),
          )),
        ),
        right && h('section', { className: 'fixture-section', 'data-fixture': 'composer' },
          h('h2', null, 'Composer'),
          h('div', { className: 'fixture-composer', 'data-composer-card': 'true' },
            h('div', { className: 'fixture-overlay-anchor', 'data-composer-overlay': 'true' },
              overlay && h(overlay.component, injected(overlay, { t, useInput, inputActions, useProjection, sessionId: fixture.sessionId })),
            ),
            h('textarea', { className: 'fixture-draft', value: fixture.input.draft, readOnly: true, 'aria-label': 'draft' }),
            h('div', { className: 'fixture-toolbar' },
              h(right.component, injected(right, { t, useInput, inputActions, useProjection, sessionId: fixture.sessionId })),
            ),
          ),
        ),
      );
    };
  }

  // Real Host projection shape: the brief lives under latest.brief, while
  // route/status sit on latest. Older flat fixtures are covered by core tests.
  fixture.projection = {
    latest: {
      status: 'ok', route: 'test/fast',
      brief: { kind: 'build', intent: '按类型整理桌面', explicit: ['按类型'], inferred: ['不删除文件'], unknowns: [], acceptance: ['桌面文件已归类'], ambiguities: ['整理可能指归档或清理'] },
    },
    okCount: 1, fallbackCount: 0,
  };

  window.__fixture = {
    get registrations() { return fixture.registrations; },
    get saves() { return fixture.saves; },
    get input() { return fixture.input; },
    get inputActionsLog() { return fixture.inputActionsLog; },
    get optimizeRequests() { return fixture.optimizeRequests; },
    get projection() { return fixture.projection; },
    set projection(v) { fixture.projection = v; for (const listener of [...fixture.projectionSubscribers]) listener(); },
    get modelSelection() { return fixture.modelSelection; },
    setModelSelection(v) { fixture.modelSelection = v; for (const listener of [...fixture.projectionSubscribers]) listener(); },
    setSessionId(id) { fixture.sessionId = id; for (const listener of [...fixture.sessionSubscribers]) listener(); },
    setConfigForm(patch) { Object.assign(fixture.configForm, patch); fixture.configSubscribers.forEach(listener => listener()); },
    setInput,
    setConfig(patch) { Object.assign(fixture.config, patch); fixture.configSubscribers.forEach(listener => listener()); },
    setLocale(id) { localeService.setActive(id); },
    queueOptimize(responses) { fixture.optimizeQueue.push(...responses); },
    setFailModels(v) { fixture.failModels = v; },
    draftState() {
      return {
        registrations: fixture.registrations.map(r => ({ name: r.name, id: r.id, order: r.options.order })),
        input: fixture.input,
        inputActionsLog: fixture.inputActionsLog,
        optimizeRequests: fixture.optimizeRequests,
        saves: fixture.saves,
      };
    },
    resetLog() { fixture.inputActionsLog.length = 0; fixture.optimizeRequests.length = 0; fixture.saves.length = 0; },
    load() {
      const entry = window.__plugin;
      if (!entry || entry.id !== 'dsh-intent-interpreter') throw new Error('plugin bundle was not registered');
      const exports = entry.factory(id => {
        if (id === '@deepseek-ai/dsh-client-ui-slots/client') return reactShim;
        if (id === 'react') return React;
        if (id === 'react-dom') return ReactDOM;
        throw new Error(`unexpected external module: ${id}`);
      });
      const reactShim = {};
      exports.apply(ctx);
      fixture.pluginExports = exports;
      const rootEl = document.getElementById('root');
      rootEl.replaceChildren();
      fixture.root = ReactDOM.createRoot(rootEl);
      fixture.root.render(h(makeHarness()));
      return true;
    },
    dispose() {
      if (fixture.root) { fixture.root.unmount(); fixture.root = null; }
      for (const dispose of fixture.disposers.splice(0)) { if (typeof dispose === 'function') dispose(); }
    },
  };
})();
