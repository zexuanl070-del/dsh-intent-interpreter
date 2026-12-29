/**
 * Minimal, in-memory DSH contract fixture for dsh-intent-interpreter's browser
 * half. Stands in only for slots, locale, and configForms. Real React 19 is
 * supplied by the test. Nothing touches a DSH profile or makes network calls.
 */
(function () {
  'use strict';
  const React = window.React;
  const ReactDOM = window.ReactDOM;
  const h = React.createElement;
  window.__ModuleLoader__ = { load(record) { window.__plugin = record; } };

  const fixture = {
    locale: 'zh',
    config: { enabled: true, provider: '', model: '' },
    registrations: [],
    disposers: [],
    localeSubscribers: new Set(),
    configSubscribers: new Set(),
    saves: [],
    root: null,
    pluginExports: null,
  };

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

  const configForms = {
    get(ns) {
      const form = {
        getSnapshot: () => ({ value: { ...fixture.config }, revision: 1, status: 'ready' }),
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

  const ctx = {
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') fixture.disposers.push(dispose); return dispose; },
    locale: localeService,
    slots,
    configForms,
    remote: {},
    inject: () => {},
  };

  function makeHarness() {
    return function Harness() {
      const locale = React.useSyncExternalStore(
        listener => localeService.subscribe(listener),
        () => fixture.locale, () => fixture.locale,
      );
      const section = fixture.registrations.find(r => r.name === 'settings.section');
      const dock = fixture.registrations.find(r => r.name === 'conversation.composer.dock');
      return h('div', { className: 'fixture-root' },
        section && h('section', { className: 'fixture-section' },
          h('h2', null, 'Settings'),
          h(section.component, {
            t: key => (fixture.locale === 'en' ? en : zh)[key] ?? key,
            hooks: {
              hostState: { getSnapshot: () => ({ ...fixture.config }), subscribe: listener => { fixture.configSubscribers.add(listener); return () => fixture.configSubscribers.delete(listener); } },
              saveSettings: async (ops, revision) => configForms.get('intent-interpreter').mutate(ops, revision),
            },
          }),
        ),
        dock && h('section', { className: 'fixture-section' },
          h('h2', null, 'Dock'),
          h(dock.component, {
            t: key => (fixture.locale === 'en' ? en : zh)[key] ?? key,
            useProjection: () => ({ latest: { status: 'ok', kind: 'build', intent: '整理桌面', explicit: [], inferred: [], unknowns: [], acceptance: [], ambiguities: [], route: 'test/fast' }, okCount: 1, fallbackCount: 0 }),
          }),
        ),
      );
    };
  }

  window.__fixture = {
    get registrations() { return fixture.registrations; },
    get saves() { return fixture.saves; },
    load() {
      const entry = window.__plugin;
      if (!entry || entry.id !== 'dsh-intent-interpreter') throw new Error('plugin bundle was not registered');
      const exports = entry.factory(id => {
        if (id === 'react') return React;
        throw new Error(`unexpected external module: ${id}`);
      });
      exports.apply(ctx);
      fixture.pluginExports = exports;
      const rootEl = document.getElementById('root');
      rootEl.replaceChildren();
      fixture.root = ReactDOM.createRoot(rootEl);
      fixture.root.render(h(makeHarness()));
      return true;
    },
    setLocale(id) { localeService.setActive(id); },
    dispose() {
      if (fixture.root) { fixture.root.unmount(); fixture.root = null; }
      for (const dispose of fixture.disposers.splice(0)) { if (typeof dispose === 'function') dispose(); }
    },
  };
})();
