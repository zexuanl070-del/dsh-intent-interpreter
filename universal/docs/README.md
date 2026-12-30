# Intent interpreter — universal (any AI CLI)

把大白话请求转成结构化「意图理解单」，不挑平台。核心是**一个零依赖的 Node 脚本**：
读 stdin 的 hook JSON（`{"prompt":"..."}`），调任意 **OpenAI 兼容**的 `/chat/completions`，
往 stdout 输出各客户端都认的 `hookSpecificOutput.additionalContext`。原话永远不改，只做追加。

面向 **Claude Code、Codex CLI、Gemini CLI、Cursor、OpenCode** 提供安装入口（以及任何遵循
`UserPromptSubmit` hook 契约的工具）。其中只有 Codex 实测到「能被 hooks/list 发现」这一层；
其余客户端的真实注入**未在本仓库验证**，详见文末矩阵。

> 不想克隆仓库？`universal/` 已打包成独立 npm 包 `intent-interpreter-universal`，但**目前还没有发布到 npm**
> （等 npm 登录后发布）。当前可先从 v0.3.0 Release 附件下载 `intent-interpreter-universal-0.3.0.tgz`，
> 再执行 `npm install -g ./intent-interpreter-universal-0.3.0.tgz`；装好后的 `intent-interpreter` 命令用法与下文一致。
> 安装器会把 hook 运行时复制到 `~/.intent-interpreter/runtime/`，不依赖 npx 缓存。

## 它做什么

对你每条自然语言输入，可选地让一个小模型生成一份任务单，包含：

- `kind`：任务类型（answer/explain/review/write/edit/build/run/research/plan/other/unclear）
- `intent`：一句话说出你想要的结果
- `explicit`：你明确说过的要求
- `inferred`：模型推断（明确标注是推断）
- `unknowns`：缺的信息（不瞎编）
- `acceptance`：验收标准
- `ambiguities`：有歧义的表述

这份任务单作为**附加上下文**交给主模型，并注明「原话是权威，推断是猜测，冲突以原话为准」。
你原来的消息一个字不动。

## 快速开始（任何支持 UserPromptSubmit hook 的客户端）

```bash
# 1) 指向任意 OpenAI 兼容端点（OpenAI / DeepSeek / OpenRouter / Groq / Ollama / LM Studio ...）
export INTENT_API_BASE="https://api.deepseek.com/v1"
export INTENT_API_KEY="sk-..."          # 本地 Ollama/LM Studio 可不填
export INTENT_MODEL="deepseek-chat"

# 2) 装 hook（会合并，不会覆盖你已有的 hook 设置）
node universal/install.cjs --target codex,claude --base "$INTENT_API_BASE" --model "$INTENT_MODEL" --key "$INTENT_API_KEY"
```

装完重启客户端（或开新会话）生效。之后每条你发的消息，都会自动带上一份任务单。

## 各平台接入

### Claude Code — 原生 UserPromptSubmit hook（未做真实客户端验证）

Claude Code 的 `UserPromptSubmit` hook 协议与 Codex 相同，输出字段都是
`hookSpecificOutput.additionalContext`。

```bash
node universal/install.cjs --target claude --base ... --model ... --key ...
```

会往 `~/.claude/settings.json` 的 `hooks.UserPromptSubmit` 里合并一条命令型 hook。
Claude Code 首次运行会**提示你确认信任**新 hook（这是 Claude Code 的安全机制，正常点同意即可）。

### Codex CLI — 原生 hook（已确认可被发现；需开启 feature flag + 信任）

```bash
node universal/install.cjs --target codex --base ... --model ... --key ...
```

Codex 用 `~/.codex/hooks.json`（若设了 `CODEX_HOME` 则读 `$CODEX_HOME/hooks.json`）。
**两个必须注意的点（实测）**：

1. Codex 默认**不启用 hooks**——要在 `~/.codex/config.toml` 里加：
   ```toml
   [features]
   hooks = true
   ```
2. Codex 默认**不运行未信任的 hook**——在 Codex TUI 里 `/hooks` 点 Trust，或在 config 里写
   `hooks.state` 的 `trusted_hash`（值等于 `codex app-server` 的 `hooks/list` 返回的
   `currentHash`）。`codex exec --dangerously-bypass-hook-trust` 实测仍被判 untrusted，
   不要指望它。

> 已验证：`codex app-server` 的 `hooks/list` 能正常发现本 hook（事件名
> `userPromptSubmit`、`handlerType: command`、`source: user`）。尚未验证：在真实 Codex
> 会话中完成 trust 后端的端到端注入。

### Gemini CLI — 按同形 hook 契约写入（未做真实客户端验证）

```bash
node universal/install.cjs --target gemini --base ... --model ... --key ...
```

写入 `~/.gemini/settings.json` 的 `hooks.UserPromptSubmit`（Gemini CLI 采用与 Claude Code
同形的 UserPromptSubmit hook 契约）。

### Cursor — 按同形 hook 契约写入（未做真实客户端验证）

```bash
node universal/install.cjs --target cursor --base ... --model ... --key ...
```

写入 `~/.cursor/hooks.json` 的 `hooks.UserPromptSubmit`。

### OpenCode — 插件形态（未做真实客户端验证）

```bash
node universal/install.cjs --target opencode --base ... --model ... --key ...
```

会写一个 `~/.config/opencode/plugins/intent-interpreter.js`（OpenCode 的插件入口）。
OpenCode 的插件 API 与 hook 契约可能随版本变化，这一项需要你用实际版本确认/微调。

## 不用 hook 也能用（任意工具）

```bash
# 直接拿一份任务单，贴到任何 AI 对话框里
INTENT_API_BASE=... INTENT_MODEL=... node universal/lib/refine.cjs --prompt "帮我把桌面按类型整理一下"
```

## 配置方式

两种，任选：

- 环境变量：`INTENT_API_BASE` / `INTENT_API_KEY` / `INTENT_MODEL` / `INTENT_TIMEOUT_MS` / `INTENT_DISABLED=1` / `INTENT_DEBUG=1`
- 配置文件：`~/.intent-interpreter.json`（`install.cjs` 会写它，权限 0600）：
  ```json
  { "apiBase": "https://api.deepseek.com/v1", "model": "deepseek-chat", "apiKey": "sk-...", "timeoutMs": 20000 }
  ```
  路径可用 `INTENT_CONFIG` 覆盖。

## 安全与兜底

- 原话永远不改，只追加 `additionalContext`。
- 未配置 / 网络失败 / 超时 / 返回非法 JSON / HTTP 错误：**静默退出 0、不输出任何内容**，
  绝不打断你的对话，也不注入垃圾（`INTENT_DEBUG=1` 才把原因打到 stderr）。
- 明显的寒暄（"你好"、"谢谢"）和用户主动说「不用翻译」直接跳过，不消耗模型调用。
- 任务单明确标注「advisory / 原话是权威 / 推断是猜测」，防止小模型的理解偏差被当成事实。
- 每次理解是一次额外模型调用，**会消耗额外 token**——额度取决于你配置的那个端点。

## 隐私

你的消息正文会发给你自己配置的那个模型端点（和主模型本就用的同一个服务，除非你另行指定）。
脚本本身不联网、不写日志、不上传任何东西到别处；API Key 只在你本机环境变量或你本地的
配置文件中，仓库里没有、也不会写。

## 已验证 / 未验证（诚实声明）

已验证（本地 mock OpenAI 兼容服务，零真实额度消耗）：

- `refine.cjs`：URL 规范化、严格 JSON 校验、寒暄跳过、正常调用渲染、HTTP 错误/坏 JSON/超时静默退回（5 项）
- `user-prompt-submit.cjs`：stdin→stdout hook 输出格式、未配置静默、坏输入静默（4 项）
- `codex app-server hooks/list`：能发现本 hook

未验证：在真实 Claude Code / Codex / Gemini / Cursor / OpenCode 会话中完成信任后的端到端注入
（本机没有可用的相关登录态与真实模型配额）。
