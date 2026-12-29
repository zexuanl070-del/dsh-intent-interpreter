/**
 * Isolated harness using REAL DSH 0.4.0-rc.1 runtime modules from the
 * packaged installation. All state is in memory; this module never installs
 * or edits a profile, never accesses credentials and never makes network calls.
 *
 * The fake adapter is supplied only by tests so no paid/real model is invoked.
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const resolveInstallDir = () => process.env.DSH_INSTALL_DIR ?? path.join(path.dirname(path.dirname(process.execPath)), 'lib', 'node_modules', '@deepseek-ai', 'dsh');
const installDir = resolveInstallDir();

async function loadPackage(name) {
  const packageJson = require.resolve(`${name}/package.json`, { paths: [installDir] });
  const dir = path.dirname(packageJson);
  const pkg = JSON.parse(await import('node:fs').then(fs => fs.readFileSync(packageJson, 'utf8')));
  let entry = pkg.exports?.['.'];
  if (entry && typeof entry === 'object') entry = entry.import ?? entry.default;
  return import(pathToFileURL(path.join(dir, entry ?? pkg.main)).href);
}

const [cordisPkg, llmPkg, storePkg, dataPkg, sessionPkg, projectionPkg, agentPkg, loopPkg, toolsPkg, promptPkg] = await Promise.all([
  loadPackage('@deepseek-ai/cordis'), loadPackage('@deepseek-ai/dsh-llm'), loadPackage('@deepseek-ai/dsh-session-store'),
  loadPackage('@deepseek-ai/dsh-session-data'), loadPackage('@deepseek-ai/dsh-session'), loadPackage('@deepseek-ai/dsh-session-projection'),
  loadPackage('@deepseek-ai/dsh-agent'), loadPackage('@deepseek-ai/dsh-agent-loop'), loadPackage('@deepseek-ai/dsh-tools'), loadPackage('@deepseek-ai/dsh-system-prompt'),
]);
const Context = cordisPkg.Context;
const LlmRuntime = llmPkg.default, LlmAdapter = llmPkg.LlmAdapter;
const SessionStore = storePkg.default;
const SessionDataService = dataPkg.SessionDataService, ArraySessionData = dataPkg.ArraySessionData;
const SessionProjectionRegistry = projectionPkg.default;
const AgentRegistry = agentPkg.default, AgentLoop = loopPkg.default, ToolsService = toolsPkg.default, SystemPrompt = promptPkg.default;

/** In-memory SessionDataService: only for tests. Captures data for append inspection. */
export class MemorySessionData extends SessionDataService {
  data = new Map();
  async createData(header, options) {
    // Use the real array data class so projection cache, append validation and
    // surface mechanics are unmodified. The seed is empty in normal test use.
    const { checkSessionLog } = await loadPackage('@deepseek-ai/dsh-session');
    const log = checkSessionLog(header.id, header, [...(options.seed ?? [])], options.inheritedEventCount ?? 0, 'snapshot');
    const instance = new ArraySessionData(log, this);
    this.data.set(header.id, instance);
    return instance;
  }
  async open(id, options) {
    if (!this.data.has(id)) throw new Error(`No session ${id}`);
    return this.data.get(id);
  }
}

/** Test-only streaming adapter. The real LlmRuntime still validates and routes requests. */
export class StubAdapter extends LlmAdapter {
  constructor(responder) { super(); this.responder = responder; this.calls = []; this.counter = 0; }
  async prepareCall(provider, model) { return { model: await this.resolveModel(provider, model), stream: options => this.stream(options) }; }
  async *stream(options) {
    this.calls.push(options);
    const reply = await this.responder(options, this.calls.length - 1, this);
    const index = this.counter++;
    if (typeof reply === 'string') {
      yield { type: 'block-start', index, blockType: 'text' };
      yield { type: 'text-delta', index, text: reply };
      yield { type: 'block-end', index, block: { type: 'text', text: reply } };
      yield { type: 'finish', reason: { kind: 'stop' } };
      return;
    }
    if (reply?.error) throw reply.error;
    if (reply?.hang) {
      await new Promise((resolve, reject) => {
        if (options.signal?.aborted) return reject(options.signal.reason ?? new Error('aborted'));
        options.signal?.addEventListener('abort', () => reject(options.signal.reason ?? new Error('aborted')), { once: true });
      });
    }
    if (reply?.finish) {
      if (reply.text) {
        yield { type: 'block-start', index, blockType: 'text' };
        yield { type: 'text-delta', index, text: reply.text };
      }
      if (reply.reasoning) { yield { type: 'block-start', index: index + 1000, blockType: 'reasoning' }; yield { type: 'reasoning-delta', index: index + 1000, text: reply.reasoning }; }
      if (reply.tool) { yield { type: 'tool-call-delta', index: index + 1001, id: 'call-1', name: 'bash', argumentsDelta: '{}' }; }
      yield { type: 'finish', reason: reply.finish };
    }
  }
}

/** Start actual services and the real AgentLoop inside an isolated in-memory Context. */
export async function createHarness({ responder, plugin, pluginConfig = {} } = {}) {
  const ctx = new Context();
  const logs = [];
  ctx.logger.warn = (...args) => logs.push(args.map(String).join(' '));
  ctx.logger.error = (...args) => logs.push(args.map(String).join(' '));
  // Only the minimal core services. No configEditor/settings/profile/credentials.
  await ctx.plugin(MemorySessionData);
  await ctx.plugin(SessionStore);
  await ctx.plugin(LlmRuntime);
  await ctx.plugin(SessionProjectionRegistry);
  await ctx.plugin(SystemPrompt, { includeHarnessIdentity: false, includeRuntimeContext: false, personaPrefix: '', personaSuffix: '', toolOrder: undefined });
  await ctx.plugin(ToolsService);
  // Mount the real native root plugin with no tools; no custom root shim.
  await ctx.plugin(await loadPackage('@deepseek-ai/dsh-tool-registry-native'));
  await ctx.plugin(AgentRegistry);
  const adapter = new StubAdapter(responder ?? (() => '{}'));
  ctx.llm.registerAdapter(['test'], adapter);
  await ctx.plugin(AgentLoop, { maxParallelToolCalls: 1 });
  let pluginFiber;
  if (plugin) {
    // The Loader validates the plugin's Config against plain values and hands
    // volatile refs to `apply`. `ctx.plugin` performs that validation itself.
    pluginFiber = await ctx.plugin(plugin, { enabled: true, provider: '', model: '', timeoutMs: 1000, maxOutputTokens: 500, ...pluginConfig });
  }
  return { ctx, adapter, logs, pluginFiber };
}

export function textMessage(text, source = { kind: 'user' }) {
  return { role: 'user', id: `m-${Math.random().toString(36).slice(2)}`, content: [{ type: 'text', text }], source };
}

export async function createAgent(harness, provider = 'test', model = 'main-model') {
  const handle = await harness.ctx.agents.create({ agentOptions: { provider, model } });
  return handle;
}

export async function waitFor(condition, { timeoutMs = 4000, stepMs = 10 } = {}) {
  const start = Date.now();
  for (;;) {
    const value = await condition();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise(resolve => setTimeout(resolve, stepMs));
  }
}

export { Context };
