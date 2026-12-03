> Subagents default to built-in `controlled-pi`, using the main agent’s configured model, provider and authentication. No Docker, external CLI or extra API key is required. Each dispatch is an independent one-shot task; `manage_agent` supports only `status` / `wait` / `interrupt` / `close` / `history`, not `send` / `resume` / `rebase`.

<p align="center">
  <a href="./LICENSE"> <img src="https://img.shields.io/badge/license-FSL--1.1--ALv2-blue?style=flat-square" alt="License"> </a>
  <a href="https://nodejs.org"> <img src="https://img.shields.io/badge/node-%3E%3D22.19.0-green?style=flat-square" alt="Node"> </a>
  <a href="#requirements"> <img src="https://img.shields.io/badge/runs%20on-Android%20%2F%20Termux-3ddc84?style=flat-square" alt="Runs on Android/Termux"> </a>
</p>

<div align="center">
  <h1>Axum Agent</h1>
  <p>A full coding agent in one command: the Pi core plus 12 hand-picked extensions, wired together and launched as one. Runs on macOS, Linux, Windows, and Android/Termux.</p>
</div>

> One `npm install -g` from the main-branch tarball and everything is in place: no clone, no build step, no extension shopping.
>
> Quick Start: [Quick Start](#quick-start) • Requirements: [Requirements](#requirements)
>
> Translations: [English](./README.md) • [日本語](./README.ja.md) • [中文](./README.zh-CN.md)

- **Command hooks** — configure `hooks` in `~/.pi/agent/hooks.json`, `.pi/hooks.json` or `.pi/hooks.local.json`. Supports synchronous command hooks for session, prompt, tool, Stop and compaction events; project hooks require project trust. Set `disableAllHooks: true` to disable.

## Highlights

- **One command, full toolkit** — the Pi core and 12 bundled extensions (slash shortcuts, background agents, persistent memory, todos, web tools) install and start together; the self-contained runtime lives in your user cache, so reinstalls skip first-run setup.
- **Runs on your phone** — first-class Android/Termux support: the same one-liner turns Termux into a coding agent.
- **Background agents at one keystroke** — `/spawn` (independent task), `/scout` (independent research), `/blueprint` (plan mode) each fire a background agent with a live progress widget and deliver the finished result back automatically.
- **Persistent cross-session memory** — `pi-memory` keeps memory in a single JSON file with zero native deps (`/memory save|find|recall|clear`).
- **MCP built in** — `axum mcp add` and you are done; servers use the standard `mcpServers` format shared with Cursor, Claude Code, and Codex.
- **Web-based config + safe mode** — provider, retry, and system-prompt settings live in a local web UI; any broken extension can be bypassed to launch only the Pi core.

## Requirements

- **Node.js** >= 22.19.0
- **npm** >= 9
- A terminal on macOS, Linux, or Windows; Android/Termux is supported too.
- An OpenAI-compatible API key (or any provider you configure in the web UI).

## Quick Start

Install Axum globally from the main branch tarball:

```bash
npm install -g https://github.com/SakuraByteCore/AxumAgent/archive/refs/heads/main.tar.gz
```

Global installation also registers `pi` in the npm global executable directory. Tools such as Magpie can discover it on `PATH` without a prior Axum session. `pi [args...]` uses the same entry as `axum code [args...]`: Axum defaults, bundled extensions, configuration and sessions stay shared. `pi --version` reports the bundled Pi version; `axum --version` reports the Axum version.

Keep the npm global executable directory on the external tool's `PATH`; restart tools opened before installation. If another package owns `pi` in the same npm prefix, npm reports `EEXIST`. Uninstall that package or use a separate prefix instead of forcing an overwrite.

Start the agent directly:

```bash
axum
```

Configure your Provider and System Prompt on the Web UI:

```bash
axum web
```

Already have a working model? Run `/skill:add-provider` in Axum and share a redacted OpenAI-compatible cURL example or the base URL and model ID. The skill adds a local entry without changing project code. It checks registration separately from credential readiness. Set the key variable in the environment that launches Axum; an existing session cannot inherit a later export. If you have no working model yet, use `axum web` first.

Saving a provider does not change the global default provider, model, or thinking level. The first provider you add becomes the default automatically. Use **Set Default** on the provider list to change the global default.

Click **Export** on a saved provider to download only that provider as JSON, including its API key and model settings. **Import providers** accepts this file and overwrites the complete record when the name already exists; unrelated providers stay unchanged. Single-provider exports omit sessions and prompt history. If the exported provider is the current default, its default selection is restored on import. **Export all providers** keeps the existing bulk migration behavior. Keep exported files private; export the old record before importing to restore it later.

Chat in the browser with the bundled pi-web UI (shares providers and sessions with `axum code`):

```bash
axum chat
```

Launch the agent:

```bash
axum code
```

> Tip: in a repository checkout, run `node bin/axum.js code` (or the installed `code` command) to skip the `npm run` wrapper and shave ~0.2s off every startup.

Open the bundled pi-plugins skill guide for plugin management workflows:

```text
/plugin-create-mode
```


```bash
axum code --safe
```

Check health:

```bash
axum --version
axum doctor
```

`/loop <prompt>` runs the same prompt whenever the session is idle and the next round is due. It stops automatically only after the model confirms acceptance. The model can set the next delay (1 minute to 1 hour); otherwise the next round starts as soon as the session is idle. Use `/loop cancel <id|all>` to stop it early. Dynamic loops expire after seven days and do not resume after restart.

## Bundled Runtime

The distribution ships these packages, all in one install:

- `@earendil-works/pi-coding-agent`
- `pi-bar` (AxumAgent bundled fork, absorbs the former pi-header). The Codex status bar automatically queries Sub2API or New API; `/balance` refreshes it manually. New API shows the current API token’s remaining quota (`∞` for unlimited quota), or the account balance when the site allows `user_quota` queries. No provider-name configuration is needed; unsupported endpoints or denied requests hide the balance.
  - If those endpoints are unsupported, the bar falls back to `/v1/dashboard/billing/subscription` and `/v1/dashboard/billing/usage` (legacy One API billing). It subtracts usage in cents from the USD limit. The unlimited-token sentinel displays `∞`, not an account balance; `/balance` labels it as token quota.
  - Context percentages refresh on every streaming delta; values use an estimate until provider usage arrives. UA labels show only the text before the first `/`; without `/`, they keep the full text unless terminal width requires clipping.
- `pi-companion` (merged pi-shortcuts + pi-guard: slash shortcuts /plan /clear /ralph /loop /rules /claude /plugin-create-mode, response guard, advisory watcher, bundled claude-driver skill)
- `@narumitw/pi-goal` (all `/goal` prompts—start, goal updates, resume, automatic continuation, and active-goal system prompts—share non-regression rules for code changes: preserve existing functionality, run affected existing tests, never delete or weaken assertions, fix failures before delivery, and report risks, validation, and recovery plans); the same entry points also inject a prompt rule forbidding model calls to `dispatch_agent backend="controlled-pi"`, including calls that omit `backend`. Work stays on the main thread; bypasses through other tools, aliases or external processes are forbidden. This prompt rule does not remove tool registration or change explicit user commands
  - Axum auto-resumes automatic-turn and repeated-output checkpoints by default; these checkpoints are not hard cost limits. Each checkpoint sends only one current continuation. In the agent directory's `pi-goal.json`, set `"autoResumeOnContinuationLimit": false` or `"autoResumeOnNoProgress": false` to pause at the corresponding checkpoint. Settings survive save/reload. Reload the extension or start a new session after changing them; token-budget and provider-usage stops remain unchanged.
- `pi-web-access` (web search, extraction, and curation tools: /websearch, /curator, /google-account, /search)
- `pi-hashline-edit-pro`
- `@gamaraan/todos-tool` (structured todo tracking: the `todo` tool maintains a plan checklist rendered as a live HUD above the editor, plus the `/todo` and `/todos-configure` commands)
- `pi-agent` (vendored from @giladbarnea/pi-user-agents: proactive, goal-driven background delegation with a live progress widget; small tasks stay inline without requiring a special command, `-P/--plan` for plan-mode background dispatch, one-keystroke `/spawn` `/scout` `/blueprint` presets, plus `/dispatch` and the `dispatch_agent` tool for agent-driven batch fan-out)
- `/agent` now inherits all active tools through parent approval; `outputSchema` validates child results, `history` queries persisted tasks, and `lsp` provides diagnostics and navigation. Batch dispatch and role presets reduce repeated setup; child execution has no timeout. AST query/preview/edit and Node Inspector debugging are included. See [pi-agent](plugin/pi-agent/README.md).
- `pi-agent`: `dispatch_agent` is the only model-callable child dispatch entrypoint; `manage_agent` retains lifecycle management. Legacy `pi-subagents` loading and supervisor tools are disabled.
- `pi-memory` (persistent cross-session memory in a single JSON file: /memory save|list|find|remove|recall|clear; zero native deps)
- `pi-remote-control`（显式 `/remote on` 绑定当前会话，配合腾讯 OpenClaw 微信插件远程执行；[配置说明](docs/features/wechat-openclaw-control.md)）
- `@ff-labs/pi-fff` (desktop only: FFF-powered file search with frecency ranking; excluded on Android and Windows)

The desktop pet is hidden by default. Run `/pet` in the interactive terminal to show it. It stays closed after a reload or session switch until you run `/pet` again. Set `AXUM_DESKTOP_PET=0` to disable the command.

## Install Additional Extensions

```bash
axum install npm:pi-foo@1.0.0
axum uninstall pi-foo
```

`install` fetches the given npm package through the same cache pipeline as the bundled set, records it in `~/.axum/packages.json` (override with `AXUM_USER_PACKAGES_FILE`), compiles its extension entry points, and loads them on the next `axum code` start. Installing a package name that is already in the bundled set is rejected; Axum manages those versions. If the install fails midway, the manifest is rolled back to its previous state. On Windows prefer extensions that ship strip-safe TypeScript (no decorators, enums, or other syntax the built-in type stripper cannot handle), since Windows relies on the stripper instead of a local `tsc`. Only the first entry in the package's `pi.extensions` list is loaded.

## MCP Servers

MCP support is built into the bundled Pi runtime (0.99+); no extension install is needed. Add a server and you are done:

```bash
axum mcp add        # interactive: name, stdio command or http(s) url, args, env
axum mcp list       # show configured servers
axum mcp remove <name>
```

Inside `axum code`, run `/mcp` to inspect connections and manage servers in the session.

Servers are stored in the standard `mcpServers` JSON format shared with Cursor, Claude Code, and Codex, written where Pi reads them natively: the project `.pi/mcp.json` or the user-level `~/.pi/agent/mcp.json`. The project file is preferred once it exists; flags `--project` / `--global` on `axum mcp add` force one file. For stdio servers the command line may include arguments; the first token becomes the command and the rest are stored as `args`. `axum doctor` reports whether your config files are valid JSON and warns if the legacy pi-mcp-adapter extension is still installed — it would replace the built-in `/mcp`.

## Configure a Provider

Save it from the Provider tab in `axum web` (see [Quick Start](#quick-start) for how to launch).

Fields:

- **API form**. `openai-completions` (default) speaks the OpenAI-compatible protocol and works with any such endpoint. `anthropic-messages` speaks the native Anthropic protocol; its base URL is `https://api.anthropic.com` without `/v1`, and since that endpoint exposes no model list you pick a model from a preset or enter the ID manually.
- **Base URL**, e.g. `https://api.moonshot.cn/v1`
- **API Key**
- **Model**. Providers without `/models` can be entered manually.
- **Context window** is separate from the maximum output tokens. Edit it per model in the provider page and save, then start a new `axum code` process to load it. Use `/ctx <tokens>` to update the current session immediately. Without a manual edit, the saved value wins, followed by `/models` metadata, an exact built-in catalog match, the selected preset, and finally 128000 tokens.
- **Presets** (optional). One-click templates for Anthropic (`https://api.anthropic.com`, native form) and OpenAI Chat (`https://api.openai.com/v1`) that fill API form, base URL, provider name, token defaults and model candidates. Add your API key and pick a model to save.

Saved to:

- `~/.pi/agent/models.json`
- `~/.pi/agent/axum.json`

After saving, launch the agent again:

```bash
axum code
```

Providers on the `openai-completions` form default to `supportsDeveloperRole=false` / `supportsReasoningEffort=false`; the `anthropic-messages` form carries no compat block and defers to pi-ai.

**Codex Responses gateway compatibility.** In both `axum code` and `axum chat`, all `openai-responses` / `openai-codex-responses` adapter entry points send a nonempty top-level `prompt_cache_key`: root `axum.json` override > SDK `sessionId` > temporary UUID v4. The SDK session ID and its UUID version stay intact: turns, retries and resumed sessions reuse the key; new/reset sessions get a new key unless a fixed override is configured. `cacheRetention: "none"` keeps this routing stickiness key. This fixes gateway compatibility; the public OpenAI Responses API does not universally require this field. Live gateway validation has not been performed.

Merge optional root fields into `${PI_CODING_AGENT_DIR}/axum.json` (default `~/.pi/agent/axum.json`), then restart `axum code` / `axum chat` to load them. Omit `prompt_cache_key` to use automatic session keys; the example pins a route explicitly:

```json
{
  "prompt_cache_key": "my-gateway-route",
  "userAgent": "my-client/1.0",
  "codexHeaders": {
    "originator": "codex_cli_rs"
  }
}
```

Header precedence is request `options.headers` > `model.headers` > root `codexHeaders` > defaults. User-Agent selection is `AXUM_USER_AGENT` > root `userAgent` > `codex_cli_rs/0.125.0 (OS version; arch) TERM`, with the real OS version, architecture and terminal identifier; default `originator` is `codex_cli_rs`. `codexHeaders` also accepts `OpenAI-Beta`: HTTP does not force the old `responses=experimental` value; WebSocket keeps the SDK protocol Beta unless overridden by configuration or higher-priority headers.

## Retry Settings

In the retry tab of `axum web`, configure the automatic retry strategy for failed API requests (see [Quick Start](#quick-start) for how to launch).

Options:

- **Enable retry** — default off. Pi core defaults to on, but Axum requires explicit enablement.
- **Max retry count** — default `3`.
- **Base backoff delay (ms)** — default `2000`. Exponential backoff: `baseDelayMs * 2^(attempt-1)`.
- **Fixed retry delay (ms)** — default `3000`. Fixed-cadence delay (with jitter) for the strict-429 rate-limit and connection-error exemption lanes, which do not consume the retry budget above.

Retries target overload, rate-limit, and server errors. Context overflow is **not** retried (it is handled by compaction).

Saved to:

- `~/.pi/agent/settings.json`

## Edit the System Prompt

Edit it from the System Prompt tab in `axum web` (see [Quick Start](#quick-start) for how to launch).

Defaults to:

```text
~/.pi/agent/SYSTEM.md
```

Targets:

- **Global `SYSTEM.md`** — default. Replaces the standard prompt.
- **Global `APPEND_SYSTEM.md`** — appends to the standard prompt.
- **Project `APPEND_SYSTEM.md`** — `<cwd>/.pi/APPEND_SYSTEM.md`.
- **Project `SYSTEM.md`** — `<cwd>/.pi/SYSTEM.md`.

It shows a diff before saving. If the file was changed externally, saving is refused.

Saved rules are picked up automatically by the next user message in the same session. No restart or `/reload` is required. Project-level rules keep Pi's normal trust and priority rules.

## Plan Mode

Run `/plan` to enter read-only mode without starting a model turn, then describe the task. Use `/plan <requirement>` to enter and send the task in one step with your plan template.

- The terminal opens a review menu when the plan is ready. Use `/plan review` to reopen it. Send feedback to revise the plan; this invalidates the previous approval option.
- Choose **Approve and implement** or run `/plan approve` to implement the current proposal under normal tool permissions. Run `/plan cancel` to leave without executing it.
- Planning allows file inspection but blocks edits, most shell commands, and tools outside the read-only allowlist. Scheduled `/loop` runs wait until planning ends. Resuming a session restores its planning state.

Plan mode governs model tool calls, not commands you run yourself. `/blueprint` still relays a plan separately; `/build` keeps its own prompt workflow.

## Customize the `/plan` Prompt

`/plan` supports a user-level prompt override file:

```text
~/.pi/agent/plan-prompt.md
```

Rules:

- If the file does not exist, Axum falls back to the built-in `/plan` prompt.
- If the file exists, Axum uses its content as the `/plan` prompt template.
- The file must include the placeholder `{{requirement}}` so Axum knows where to inject the user requirement.
- If the file exists but is empty, or does not contain `{{requirement}}`, `/plan` stops with an error instead of sending a broken prompt.

You can also edit this file from the axum web setup page: open **Settings → System Prompt** and switch the mode dropdown to `plan-prompt.md (/plan template)`. The web editor enforces the same `{{requirement}}` rule, and a **Restore built-in template** button deletes the file so `/plan` falls back to the built-in prompt.

Example:

```md
[Requirement]
{{requirement}}

[Objective]
Talk the technical solution through and finalize it: make the details clear, make the implementation clear, and put together a concrete plan we can actually follow, with a one-sentence plain-English explanation of what to expect.

[Rules]

1. Do read-only research only; do not modify files, write code, or provide code snippets.
2. Only when I explicitly say "generate" should you carry out the implementation; otherwise, stay in research and discussion mode.
3. Please say clearly, in plain and simple language, what result you are trying to achieve right now.
```

## One-Keystroke Background Agents

For two or more worthwhile independent file, module or validation lanes, the parent should dispatch early with explicit context, exclusive file ownership, interfaces and acceptance checks, while doing the critical path itself. The parent collects results, remediates omissions or conflicts and performs unified verification. Simple or tightly coupled work stays inline; shared files have one owner and dependent lanes wait for prerequisite evidence. This is model policy, not a deterministic scheduler. New requirements need a new incremental task after inspecting existing effects, not continuation of an old child.

Three preset commands bake in the common `/agent` flag combinations, so dispatching a background agent takes zero flag decisions:

```text
/spawn fix the login bug        # = /agent -s fix the login bug
/scout why does the build fail  # = /agent -i why does the build fail
/blueprint add dark mode        # = /agent -P -s add dark mode
```

- `/spawn <task>` — dispatches an independent one-shot task and delivers the result back automatically; provide necessary context explicitly.
- `/scout <task>` — starts independent research without conversation history.
- `/blueprint <task>` — runs in plan mode in the background and delivers the finished plan back verbatim.

Extra flags still compose: `/spawn -m gpt-5 …` works, because each preset is just a prefix over the shared `/agent` parser, widget, and lifecycle. `/agent [options] <task>` follows the same one-shot contract.

## Switch Models with `/usemodel`

`/usemodel` reads the models configured in `~/.pi/agent/models.json` and opens an interactive selector that lists every model from every provider, annotating the current default:

```text
/usemodel            # open the model selector
```

Each entry is shown as `provider/model`, and the default is marked `  (default)`. Pick any model to switch to it immediately.
The switch applies only while the current session is open. It does not save the model or thinking level as a default. New sessions use their usual defaults; resuming or forking a conversation does not restore the temporary selection. Earlier replies stay in the history. Use `/model` and its “set as default” action to change the default model.

Image-capable models must declare `"input": ["text", "image"]` in `models.json`. Provider edits preserve this declaration; the companion refreshes it before input and tool calls. Images stay with the current model: `/vision` fallback routing is removed.

## Doctor

```bash
axum doctor
```

`doctor` checks the bundled Pi cache and entrypoint, and reports the health of user-installed extensions (including whether your MCP config files are valid JSON, and a warning if the legacy pi-mcp-adapter extension would replace the built-in `/mcp`).

Safe mode (`axum code --safe`) launches the Pi core without loading any of the bundled extensions above.


The bundled Pi runtime is stored in the user cache, not the npm global package directory. So reinstalling Axum usually does not repeat the first-run setup of `axum code`.

## Update

```bash
axum update
```

Reinstalls the npm global package from the main branch tarball on GitHub. There is usually no need to rerun the first-run setup afterwards.

## License

Axum Agent is released under the **FSL-1.1-ALv2** license: Functional Source License, Version 1.1, ALv2 Future License. The future license grant is Apache License 2.0. See [LICENSE](./LICENSE) for details.

## Translations

- [English](./README.md) (current)
- [日本語](./README.ja.md)
- [中文](./README.zh-CN.md)
