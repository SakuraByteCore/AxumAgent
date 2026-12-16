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

- **Hooks** — use `axum web` → **Hooks** to manage global lifecycle definitions and create, edit or delete Hook files. The default configuration is `~/.axumAgent/agent/hooks.json`; files live in `~/.axumAgent/agent/hooks/`. Existing `PI_CODING_AGENT_DIR` overrides take precedence. Trusted project Hooks remain available at `.axumAgent/hooks.json` and `.axumAgent/hooks.local.json`, but are not shown in Web. Legacy `.pi` configuration is used only when the corresponding new file is absent.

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
npm install -g https://sakurabytecore.github.io/AxumAgent/downloads/axum-latest.tgz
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

Web and ordinary `axum code` / `npm run code` sessions must use the same `PI_CODING_AGENT_DIR`. Saved connection settings, API form, model limits and reasoning settings refresh the current model; existing status fields update while idle, and the next request uses the new configuration. Requests already sent are not interrupted or replayed. Added, cloned, imported and deleted providers refresh the model registry automatically. Explicit `--thinking` and temporary model choices stay in effect; **Set Default** does not switch an already running session. If its selected model is deleted, restore the provider or explicitly select an available model; code does not silently fall back to a same-name built-in provider's credentials. `--safe` skips the companion extension and its model-setting refresh.

Use the **Import / Export** tab in `axum web` to download a JSON backup or import one. A backup includes all providers and both global and project prompt history. To include sessions, select them in the **Sessions** tab before downloading. Import replaces matching providers, sessions, and prompt history groups. Click **Export** on a saved provider to download only that provider, without sessions or prompt history. Exporting the current default provider also preserves the default selection. Keep exported files private: they can contain API keys.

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

Use `CronCreate`, `CronList`, and `CronDelete` to schedule, list, or cancel session-local prompts and reminders. Recurring tasks expire after seven days; eligible tasks resume with the original session.

## Bundled Runtime

The distribution ships these packages, all in one install:

- `@earendil-works/pi-coding-agent`
- `pi-bar` (AxumAgent bundled fork, absorbs the former pi-header). The Codex status bar automatically queries Sub2API or New API; `/balance` refreshes it manually. New API shows the current API token’s remaining quota (`∞` for unlimited quota), or the account balance when the site allows `user_quota` queries. No provider-name configuration is needed; unsupported endpoints or denied requests hide the balance.
  - If those endpoints are unsupported, the bar falls back to `/v1/dashboard/billing/subscription` and `/v1/dashboard/billing/usage` (legacy One API billing). It subtracts usage in cents from the USD limit. The unlimited-token sentinel displays `∞`, not an account balance; `/balance` labels it as token quota.
  - Context percentages refresh on every streaming delta; values use an estimate until provider usage arrives. UA labels show only the text before the first `/`; without `/`, they keep the full text unless terminal width requires clipping.
  - In `npm run code`, click `✦` at the far left of the input box, or press `Alt+O`, to improve the unsent prompt with the current model, even while the main task is running or input is queued. Editing, pasting, history, completion, and submission are locked until optimization finishes. Click `■` or press `Esc` to cancel optimization and keep the original draft. Success replaces the draft without sending it, and one undo restores the original. Errors and the 60-second timeout keep the draft unchanged. Available in Codex and classic styles. Existing `Alt+O` bindings take priority.
- `pi-companion` (merged pi-shortcuts + pi-guard: slash shortcuts /plan /clear /ralph /rules /claude /plugin-create-mode, response guard, advisory watcher, bundled claude-driver skill)
  - In the `axum code` / `npm run code` terminal editor, press `Alt+C` to continue the current task without typing a user message. It preserves the unsent draft and uses a hidden control message (retained in the raw session journal). Busy sessions, queued inputs, empty sessions and plan mode do not continue; approve plans through the existing review flow.
  - A right-aligned transcript footer records each actual send-to-idle duration, including queues, tools, retries, recovery and confirmation waits. Queued sends have separate timings; continuation is labeled separately. Aborts and errors retain their status. Completed timings survive session restoration and never enter model context or prompt history. Local commands and withdrawn/undelivered inputs do not count as completed model work.
- `@narumitw/pi-goal` (all `/goal` prompts—start, goal updates, resume, automatic continuation, and active-goal system prompts—include a rule forbidding model calls to `dispatch_agent backend="controlled-pi"`, including calls that omit `backend`). Work stays on the main thread; bypasses through other tools, aliases or external processes are forbidden. This prompt rule does not remove tool registration or change explicit user commands
  - Axum auto-resumes automatic-turn and repeated-output checkpoints by default; these checkpoints are not hard cost limits. Each checkpoint sends only one current continuation. In the agent directory's `pi-goal.json`, set `"autoResumeOnContinuationLimit": false` or `"autoResumeOnNoProgress": false` to pause at the corresponding checkpoint. Settings survive save/reload. Reload the extension or start a new session after changing them; token-budget and provider-usage stops remain unchanged.
- `pi-web-access` (web search, extraction, and curation tools: /websearch, /curator, /google-account, /search)
- `pi-hashline-edit-pro`
- `@gamaraan/todos-tool` (structured todo tracking: the `todo` tool maintains a plan checklist rendered as a live HUD above the editor, plus the `/todo` and `/todos-configure` commands)
- `pi-agent` (vendored from @giladbarnea/pi-user-agents): background dispatch is off by default. Opt in to use `/spawn`, `/scout`, `/blueprint`, `/dispatch`, and the `dispatch_agent` batch tool with live progress.
- `/agent` is disabled. Explicit `dispatch_agent` full-tools mode still uses parent approval. For `outputSchema`, history, 11 read-only LSP actions, `ast`/`ast_grep`, local `code_search` (text ranking or LSP symbols, not vector embeddings), and Node Inspector debugging, see [pi-agent](plugin/pi-agent/README.md).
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

## Global Hooks

Open `axum web` and select **Hooks**. Create a file such as `task-summary.md`, save its contents, then create a named `TaskCompleted` prompt Hook and select that file. The Web page manages global definitions and files only; it shows the actual source and save paths. File creation does not enable a Hook, and saving a command never executes it.

`Stop` remains a command check before settlement. `TaskCompleted` is Axum's successful final-settlement event, not Claude Code's task-marking event or JSON prompt evaluator. Prompt Hooks run serially in the current session after recovery and queued user input have priority. Their own completion does not start another chain. The trigger message shows the Hook name; results, tools and approvals remain visible.

Background extension messages that start their own run do not trigger `TaskCompleted`. An explicit `Alt+C` continuation or a user follow-up handled in that run can still trigger it at successful settlement.

Use the ↑ / ↓ buttons to move Hooks within the same lifecycle; each move saves immediately. The list shows the configured order, including disabled entries. At runtime, enabled matching Hooks run in configuration-source order (global → trusted project → project-local), then group order, then handler order. Moving across groups keeps each Hook's original matcher and group metadata. Different lifecycle events cannot be reordered against each other.

Before the first `TaskCompleted` prompt is dispatched, the latest saved order is used. A chain already started keeps its original order without repeating or skipping Hooks just because they moved; the next task uses the new order. Disabled, removed or changed definitions are still checked before dispatch. If editing unsaved fields, cancel the discard prompt to keep them; a stale save reports a conflict and never overwrites newer configuration.

```json
{"hooks":{"TaskCompleted":[{"hooks":[{"type":"prompt","name":"Task summary","promptFile":"hooks/task-summary.md"}]}]}}
```

`promptFile` is relative to the selected configuration root. Inline `prompt` is an alternative, not an additional source. Defaults are `~/.axumAgent/agent/hooks.json` and its `hooks/` directory; an existing `PI_CODING_AGENT_DIR` overrides both. The corresponding new config takes priority over legacy `.pi`; a malformed new file never falls back. The Web editor saves to the new location, not the legacy source. Create referenced files in the displayed destination before saving a legacy definition there.

Use **Save Hook settings** to persist the global disable switch. New Web definitions start disabled; enable a Hook explicitly when saving it. A Hook's `enabled: false` disables that definition. File saves detect concurrent changes. Deleting a definition retains its file; deleting a referenced prompt file is blocked until its references are removed. File deletion is conservatively blocked while command definitions exist because arbitrary shell references cannot be proved safe, regardless of the extension. Only managed `.md`, `.js`, `.sh` and `.ps1` files are editable; no arbitrary paths or recursive directory deletion are supported.

Missing/empty prompt files fail visibly. Configuration changes apply to later dispatches, not an already submitted prompt. Names are presentation metadata: full prompts still reach the model and may be stored in raw session records. No extra write, Git or publishing permission is granted.

## Configure a Provider

Save it from the Provider tab in `axum web` (see [Quick Start](#quick-start) for how to launch).

Fields:

- **API form**. `openai-completions` (default) speaks the OpenAI-compatible protocol and works with any such endpoint. `anthropic-messages` speaks the native Anthropic protocol; its base URL is `https://api.anthropic.com` without `/v1`, and since that endpoint exposes no model list you pick a model from a preset or enter the ID manually.
- **Base URL**, e.g. `https://api.moonshot.cn/v1`
- **API Key**
- **Model**. Providers without `/models` can be entered manually.
- **Request transport**. For Responses providers, select **Stream** (HTTP SSE, default) or **WebSocket** in **Provider → Preferences**. Save to apply to the next request without restarting a session running this version. The endpoint must support WebSocket.
- **Context window** is separate from the maximum output tokens. Edit it per model in the provider page and save; a running ordinary `axum code` / `npm run code` session updates its current model and existing status display without a restart or `/reload`. Without a manual edit, the saved value wins, followed by `/models` metadata, an exact built-in catalog match, the selected preset, and finally 128000 tokens.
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

Prompt commands such as `/plan <requirement>` and `/build <requirement>` display the command and your requirement, not the expanded template. Prompt history keeps only your original input; generated templates are not added.

- The terminal opens a review menu when the plan is ready. Use `/plan review` to reopen it. Send feedback to revise the plan; this invalidates the previous approval option.
- Choose **Approve and implement**, run `/plan approve`, or send `[approval][/approval]` on its own unindented line to implement the current ready proposal under normal tool permissions. The marker may appear within a longer continuation; surrounding text does not replace the proposal. It only works for direct user input while the session is idle with no queued messages. Missing proposals and busy sessions stay read-only; quoted markers, code examples and extension messages do not approve. Run `/plan cancel` to leave without executing it.
- Planning allows file inspection but blocks edits, most shell commands, and tools outside the read-only allowlist. Scheduled prompts wait until planning ends. Resuming a session restores its planning state.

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

Edit the local file to customize `/plan`. Remove the override file to restore the built-in template.

## One-Keystroke Background Agents

Subagent dispatch is off by default. Normal work and `/quick` run inline; `manage_agent` remains available for inspection. To opt in, set `AXUM_SUBAGENT_DISPATCH=1` in the launcher environment before starting Pi. The commands below require that opt-in.

Three presets are available for background tasks:

```text
/spawn fix the login bug
/scout why does the build fail
/blueprint add dark mode
```

- `/spawn <task>` — dispatches an independent one-shot task and delivers the result back automatically; provide necessary context explicitly.
- `/scout <task>` — starts independent research without conversation history.
- `/blueprint <task>` — runs in plan mode in the background and delivers the finished plan back verbatim.

Presets still accept extra flags, for example `/spawn -m gpt-5 …`. `/agent` shows a disabled notice without dispatching a task.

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

Reinstalls the npm global package from the public GitHub Pages package built from main. No source repository access or GitHub credentials are required. There is usually no need to rerun the first-run setup.

> Clients installed from old source archives still use GitHub source URLs. Migrate with the command below. Source archives are no longer distributed; the public repository contains only the website, user documentation and rebuilt runtime packages. Development sources and history remain private.

> ```bash
> npm install -g https://sakurabytecore.github.io/AxumAgent/downloads/axum-latest.tgz
> ```

Run `axum versions` to list publicly distributed tags, and `axum update 0.1.31` (or `v0.1.31`) to install a specific version. The main package and version list refresh after a successful Pages deployment and CDN cache expiry.

## License

Axum Agent is released under the **FSL-1.1-ALv2** license: Functional Source License, Version 1.1, ALv2 Future License. The future license grant is Apache License 2.0. See [LICENSE](./LICENSE) for details.

## Translations

- [English](./README.md) (current)
- [日本語](./README.ja.md)
- [中文](./README.zh-CN.md)
