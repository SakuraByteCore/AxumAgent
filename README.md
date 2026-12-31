# Axum Agent

**A coding agent for your terminal — on desktop and Android/Termux.**

[Website](https://sakurabytecore.github.io/AxumAgent/) · [Quick Start](#quick-start) · [Update](#update) · [简体中文](./README.zh-CN.md) · [日本語](./README.ja.md)

Axum brings the Pi coding core, a curated extension toolkit, local web configuration and persistent memory into one installation.

> This is the public website and distribution repository. Development sources and history are private. Installing and updating the public runtime packages does not require GitHub authentication.

Public packages include runtime files, user guides, skills and license notices, not internal development notes. The publication checks cover current and historical-version packages and block recognizable credentials, personal machine paths and private service URLs. Regenerating a package does not erase older Git commits or cached copies.

## Highlights

- **Work in your terminal.** Code in a project directory and resume previous sessions.
- **Configure models locally.** Manage providers, models, system prompts and Hooks with `axum web`.
- **Plan before editing.** Review a read-only `/plan` proposal before approving implementation.
- **Keep useful context.** Persistent memory, session history and session-local scheduled prompts help you pick up work later.
- **Use the tools you need.** MCP, web search, code search, AST inspection, LSP and Node debugging are available through the runtime. Extensions load according to platform support.

Code analysis tools are selected by the model as needed: keyword or function discovery favors `code_search`, JS/TS structural searches use `ast_grep`, node edits start with `ast` query and preview, and definitions, references and types favor LSP; exact text still uses `grep`. Ordinary requests and custom prompts receive matching guidance without requiring tool names. Tools do not run automatically in the background and are not slash commands such as `/code_search`. When a language server is unavailable, the guidance explains the limitation and continues with text or supported AST queries without automatic installation. Run `axum update` and reopen the session to load the change.

`code_search` and `ast_grep` read multiple files with bounded concurrency and avoid redundant work on large results. Text search builds excerpts only for retained candidates, skips tokenization of chunks without ASCII query words, and stops matching once every query word is found. AST queries build node text and coordinates only for displayed results; structural searches stop building excerpts once the result limit is reached, while still counting later matches and reporting diagnostics. Bulk edits assemble the result once and apply to every matching node, retaining syntax checks and write approval. Ranking, total matches and truncation notices remain consistent; every query reads current files without a persistent index. No additional settings are required.

Both text and symbol modes of `code_search` accept only paths inside the current workspace, including symbolic-link targets. Use `read` for known external skill, installed-package or cache files, and authorized `grep` for exact text. Rejection means the search did not run, not zero matches; do not retry the same path, escape through links or omit the path to search a different location. For consecutive edits with stale or ambiguous anchors, read again and check the location before using fresh anchors; validation and undo protections remain.

For `grep`, omit `glob` if no file filter is needed; `glob: ""` also means no filter. A nonempty glob still restricts the search. For a regex error, correct the pattern or set `literal: true` to search exact text. If a path is missing, verify it before retrying.

**Reading and inserting safely.**
- `read` no longer treats a literal `U+FFFD` character as a decoding error. Empty-file results explain how to use `insert` or `replace`; when an oversized-line preview returns no rows, `nextOffset` still advances or EOF is reported. Failure to record the displayed range for anchor validation is reported as an error.
- Pass only the three-character hash in `insert`'s `anchor`. Its `lines` are literal text: `abc│`, `+abc│`, `-abc│` and duplicate lines are preserved. Embedded LF or CR in an array entry is still split into separate lines, with a warning naming the `lines` field. The call shows direction and anchor; success feedback shows the added-line count, with zero removed lines.
- Before an anchored edit writes, it rechecks the file and target; detected external changes stop the edit with `E_FILE_CHANGED`. Re-read and verify the location before retrying. Hash-store opening retries asynchronously three times at 100 ms intervals; synchronous updates fail safely with `E_HASH_STORE_BUSY` instead of waiting on a database lock. Stale-anchor checks, BOM, line endings, symlink and access checks, and undo protections remain. These checks are not a portable filesystem compare-and-swap transaction and cannot eliminate every race with external writers.

The development runtime reduces repeated filtering of disabled Hook commands and stops checking lower-priority configurations when all Hooks are disabled. Configuration changes still take effect on the next call, with permission checks and execution order unchanged. This improvement is available in the latest public development runtime; tagged packages retain the previous behavior. Restart terminal sessions after updating. It does not guarantee faster model responses or external commands.

Text and AST directory searches scan up to 1000 files and 1000 directories, skip files larger than 128 KiB, and return at most 24 KiB of formatted JSON with explicit truncation. LSP uses existing language servers; Axum does not install them automatically.

## Requirements

- Node.js **22.19.0 or newer**, with npm **9 or newer**.
- A terminal on Windows, macOS, Linux, or Android with Termux.
- A configured model provider and the credentials it requires.

<details>
<summary>Android / Termux setup</summary>

Install Node.js in Termux before running the global installation command:

```sh
pkg update
pkg install nodejs-lts
node --version
npm --version
```

Check that the installed versions meet the requirements above.

</details>

## Quick Start

**1. Install the public runtime package.**

```sh
npm install -g https://sakurabytecore.github.io/AxumAgent/downloads/axum-latest.tgz
```

**2. Configure your model.**

```sh
axum web
```

Open the Provider page, enter your API form, Base URL, credentials and model, then save. See [Configure a Provider](#configure-a-provider) for selection behavior.

The eight settings pages use a text-only sidebar, with a horizontal tab bar on narrow screens. Light and dark themes, language selection and existing settings are retained.

**3. Open an existing project directory and start coding.**

```sh
axum
```

Not sure which tool to use? Ask in plain language, for example, “Is there a skill that can help me write my first tests?” You can also enter `/skill:find-skill` followed by your task. The built-in guide checks skills and tools you already have before looking online, and never installs anything without your approval. If nothing fits, Axum can still help with the task directly.

The runtime uses a user cache; reinstalling Axum normally preserves that cache and your configuration. No source checkout or local build is needed.

### See a sharper startup portrait

In terminals that support the Kitty graphics protocol, fullscreen `axum code` displays the original high-resolution image with its transparent background. Regular mode and terminals without support show the character-art portrait. Both shrink to fit the window and leave only the welcome information and commands if there is not enough space.

To see more detail in the character art, reduce the font size using your terminal's zoom controls. In Termux on Android, pinch inward to reduce the size and outward to restore it. Axum does not change your font size.

## Commands

Enter `/web` inside an `axum code` session to start settings without a model request. It defaults to `127.0.0.1` and a random free port, and attempts to open your browser. Repeating the command reuses the service; run `/web stop` before selecting another port. Reloading resources or exiting the session closes this command's service without affecting a separate `axum web`. Reopen the session after updating; `--safe` does not load this command. Same-name `*-prompt.md` dynamic commands in `~/.pi/agent/` cannot override built-in commands; non-conflicting custom commands remain available.

| Command | Purpose |
| --- | --- |
| `axum` / `axum code` | Start the terminal coding agent |
| `axum resume` | Open the previous-session picker |
| `axum web` | Manage local providers, prompts, retries and Hooks |
| `/web [--port <port>]` | Start the same Web service inside a session; `/web stop` stops the service created by that session |
| `axum versions` | List publicly distributed versions |
| `axum update [version]` | Install main, or switch to a specific published version |
| `axum doctor` | Check runtime, extension and MCP configuration health |
| `axum code --safe` | Start Pi without bundled extensions |
| `axum --help` | Show CLI options |

Session Tree (`/tree`) defaults to user inputs only, preserving branches without listing tool results or assistant replies. Use arrow keys and `Enter` to navigate; `Ctrl+A` temporarily shows all records and `Ctrl+U` returns to user inputs. Filtering never deletes messages, and explicit filter preferences remain unchanged. If you previously saved another view, select `user-only` for the tree filter in `/settings`. Run `axum update`, then reopen the session.

In fullscreen, press `Alt+T` or enter `/timeline` to open the compact conversation timeline. Each row shows the date, time and position markers. Hover over a row or select it with the arrow keys to preview the full prompt. In terminals that only report clicks and scrolling, use the arrow keys. Scroll inside the preview or press `Page Up` / `Page Down` to read longer prompts. Click a timestamp or press `Enter` to jump and close the timeline. Press `Esc` or `Alt+T` to close it without jumping. Opening it with the shortcut keeps your draft. A filled circle marks the most recent prompt initially, then the last prompt you jumped to. Use `/tree` to find prompts no longer shown after compaction.

Global installation also registers `code` and `pi`. `pi` uses the same entry as `axum code`; `pi --version` reports Pi's version, while `axum --version` reports Axum's. Keep npm's global executable directory on `PATH`.

The latest updates fix initial typing stalls in `axum code`: startup no longer opens and scans the entire file-edit history database, and syntax grammars load in small steps. File validation, undo and highlighting remain available. Run `axum update`, then reopen `axum code`; no cache clearing or configuration changes are needed.

In the latest development build, terminal replies support richer highlighting: `<mark>…</mark>` gives key text a soft amber background, inline code has its own tint, and fenced code uses muted colors for keywords, strings, numbers, and comments. The built-in light and dark themes support this; custom themes keep their code-block colors. Run `axum update`, then reopen `axum code`.

In the terminal editor, `Alt+O` improves the unsent draft. Clear intent is rewritten directly; material ambiguity shows A/B choices below the editor. Use arrow keys to switch, then `TAB` or a mouse click to apply a choice to the draft without sending it. `Esc` or the stop button cancels and preserves the original; typing or pasting closes the choices and resumes editing. One undo restores the original. Pending choices block submission and continuation; ordinary typing and sending do not trigger extra detection. Model judgment and wait time depend on the service; missing information prompts you to add details rather than choosing for you. Repeated refreshes reuse unchanged input decoration, and large response bursts yield to keep cancellation responsive. `Alt+C` continues an idle task while preserving the draft; busy sessions, queued input and plan mode do not continue.

When a Responses session encounters `invalid_encrypted_content`, it removes the rejected encrypted reasoning items from the request and retries once, preserving user instructions and completed tool results without rewriting session history. Both HTTP and WebSocket are supported; explicit cancellation never triggers recovery. Other timeouts, rate limits and service failures still follow the existing retry settings and are not guaranteed to recover automatically.

After `/compact`, the context indicator shows `—%` until the next model response supplies usage. The default layout shows context remaining; Classic shows context used.

A new empty `axum code` session starts at `100%` context remaining in the default layout and `0%` context used in Classic. Sessions with history and unknown usage show `—%`.

Neither layout shows token throughput (`t/s`). The compact default status bar centers its first row and shows the model before the balance. Wide layouts show the balance on the main row and the model below. Balance requires provider support.

The bottom status bar adapts to terminal columns on phones and computers. Narrow layouts shorten long model and branch names before hiding secondary fields, prioritizing the model and context remaining. Wide layouts retain aligned cost and context metrics even with long names. Widening the window restores the full display without changing model or session data. Applies to `npm run code` and `axum code`; Classic keeps its layout without token throughput.

The default input is a full-width gray panel with one blank row above and below the draft. Empty or single-line input fills three rows; multiline input grows with the draft. `Alt+O` polishes the draft, and the bottom-right stop icon appears while polishing. The Classic layout retains its borders and UA label.

### Task output (experimental)

Successful terminal tasks fold only the intermediate work, keeping the full question and final reply visible. Click the summary between them to expand or hide the work; it retains status and duration. Tasks without intermediate content or an identifiable final reply do not auto-fold. Running, failed, aborted and confirmation-waiting work stays expanded; manually expanded tasks stay open across later updates and same-process session re-entry. Legacy records without reliable completion metadata stay expanded. No output or model context is deleted.

Shell calls show `Running` and `Ran` in the terminal. While a command runs, its output is available in expanded tool details; successful output appears when the command finishes. Failed calls do not clutter the default transcript. Press `Ctrl+O` to inspect the original failure details, and again to hide them. A failed call does not by itself mark the whole task as failed. The assistant handles routine tool errors and tells you what remains blocked and whether you need to act. Questions, final replies, confirmation prompts and abort notices remain visible. Click a task summary to show or hide intermediate work; clicking a tool only toggles that tool.

Run `axum update`, then reopen `axum code` to load display changes. Existing sessions and configuration are preserved.

### Task reminders

In an interactive terminal, Axum rings the terminal bell once when a task lasting at least 30 seconds finally settles. Retries, queued input and `TaskCompleted` prompt Hooks finish first. Blocking confirmation or input dialogs, including plan review, trigger an immediate reminder. Pressing `Esc` cancels the task and returns you to the editor. Service and tool failures still show their cause.

Set `AXUM_TASK_NOTIFY=0` before starting Axum to disable reminders. Set `AXUM_TASK_NOTIFY_MIN_MS` to a non-negative number of milliseconds to change the end threshold; `0` includes short tasks, and invalid values use 30000. Reminders never approve an operation.

Recognized Kitty terminals receive OSC 99 notifications; Ghostty, iTerm2, WezTerm and rxvt receive OSC 777 notifications alongside the bell. Unknown terminals receive only the bell. Notification and audible/visual bell settings must be enabled in the terminal and operating system; sending an escape sequence does not guarantee delivery. SSH/tmux forwarding may need terminal-specific setup. Print/JSON/RPC output, the desktop WebView, background child agents and `--safe` are not covered.

### Shell processes

Run `/processes` to list live shell tasks started by this Axum instance in the current workspace. It shows task IDs, executable-only summaries (arguments are not retained), PID/PGID, start time and session ownership. While the agent is busy, the list appears above the editor immediately; its history entry is appended when the turn ends.

Run `/processes stop <id>` to stop that task's verified process group without a model request. Completion is checked after `SIGTERM`; remaining verified members receive `SIGKILL` after two seconds. Other tasks are left running. Foreground servers and ordinary redirected `command &` / `nohup command >log 2>&1 &` tasks remain manageable after the launching shell returns and across sessions in the same instance.

In the desktop app, open the existing **Pi panel** to view the immediate terminal list while a task is running; submit the same commands from the composer.

Identity checks currently support Linux and Android/Termux. Other platforms report unverified tasks and refuse termination. Old orphan processes, other Axum instances, restarted hosts and daemons that leave the tracked group are not adopted. The command is unavailable in `--safe` mode.

### Reuse prompt templates in the terminal

Open `axum web` → **System Prompt** → **Prompt templates** to create, edit, or delete templates. Names start with a lowercase letter and use only lowercase letters, digits, hyphens or underscores (up to 40 characters). Use the same agent directory for Web and the terminal.

```text
Review {{module}} in {{mode|review|fix}} mode.
```

In an idle `axum code` session, run `/templates` to select a template. Text fields can span multiple lines, and choice fields offer the listed options. Every field is required; repeat the same definition to reuse its value. The result is an editable draft: press `Enter` in the composer to send, or `Esc` while filling to cancel. Web changes appear the next time you open `/templates`. After `axum update`, reopen Web settings and the terminal.

### Review changes and artifacts in the terminal

`/artifacts` is off by default and absent from command suggestions. In `axum web` → Settings, enable the artifacts switch and save, then run `/reload` or reopen the terminal session. Turning it off blocks new panel openings immediately; `/reload` or a new session also removes the command from suggestions. An already open panel is not closed automatically.

Run `/artifacts` from a Git working directory or an SVN working copy. Git separates staged and unstaged diffs; SVN compares local changes with the working-copy base and requires `svn` on your PATH. Use `↑` / `↓` to select, `Enter` to preview and `Esc` to return. PNG/JPEG previews depend on the terminal's image protocol; Kitty displays PNG. The panel does not modify files, contact the SVN server or call the model.

For HTML/HTM, SVG and `.mmd` / `.mermaid` files, press `Tab` to switch between the current working file's source and static effect, `r` to refresh and `d` to return to the diff. With installed Chromium and Kitty/iTerm2 image support, the effect is an 800 × 600 PNG snapshot; other terminals retain readable content. Scripts and external file/network resources are disabled. Mermaid covers basic `flowchart` / `graph TD`, `TB` and `LR`, up to 16 nodes and 32 arrows; other syntax remains available as source. It does not run interactive apps.

Reading and rendering happen only when requested. Repeated source/effect switches reuse a per-panel cache with a three-file, 2 MiB budget; redraws do not reread or rerender files. Refresh or reopening the panel reloads content. Source input is limited to 96 KiB and snapshots to 768 KiB, with a 10-second rendering timeout. `Esc` cancels pending previews. Run `axum update` and reopen the terminal to load this behavior.

### Review session changes and see what needs you

Run `/changes` in an idle terminal to see every file with a confirmed edit by a direct file tool in the current session branch. Repeated edits appear once, and restored files stay in the list. Press Enter on a file to see its diff when available. The reply summary, Web view, and numbered snapshots such as `/changes 2` show net changes, with diff previews for up to 16 files of 48 KiB each. The list covers edits recorded by file tools. Shell and external edits, and older edits that were never recorded, are outside that scope.

Tell the current AI “Generate a commit title from the current changes” or “Summarize this session’s edits.” It calls the read-only `changes` tool on demand for the same branch’s cumulative file list and diffs, without opening `/changes`, copying previews or starting another model request. Drafting a title does not automatically commit or rename the session.
Omit `snapshot` to include this turn’s verified completed edits; `snapshot: 1` through `16` selects the settled history shown by `/changes`. `file` selects an existing listed file, `offset` is a zero-based preview-line offset and `limit` is 1–80 lines; paging requires a file. Each response has a 32 KiB budget and prioritizes file names; exceptionally long lists may still be truncated and are marked. Diffs are bounded previews: limited tracking, legacy turn-only records, unavailable records, zero net changes and in-flight edits are distinguished. Truncation never means the complete contents were shown. Non-interactive entry points only read existing reliable branch records, without enabling additional edit tracking. The tool is also readable in `/plan`, without approving writes.
Commit titles are one plain-text line, without type prefixes, Markdown or a trailing period, normally at most 50 display columns (1 for ASCII/half-width, 2 for full-width/CJK). Use concise verb-object phrases describing user-visible results, prioritize important changes and summarize the rest with “etc” if needed. Only genuinely impossible summarization and explicit user approval permit up to 72 columns. Follow the requested language and project commit conventions. These are AI drafting guidelines, not a deterministic output validator.

Linux, macOS and Android/Termux save cumulative previews in private storage outside the workspace. Reopening or resuming with the same configuration and workspace restores the current branch's saved state. The latest snapshot retains earlier session edits even after old snapshots are evicted; history keeps up to 16 snapshots within an 8 MiB budget. Forks inherit their branch's recorded state, not later edits from other branches. Custom change summaries contain only identifiers, counts and availability flags, not file contents. Calling `changes` sends the diff preview to the current model as a tool result, which may be saved with session messages like other tool results; raw snapshots are not included. Older turn-only records remain labeled as legacy records; unrecorded early edits cannot be reconstructed. Storage failures warn and retain the current terminal's cached preview; Windows uses in-process previews. Reviewing never restores or modifies files.
In `axum web`, open **Sessions** and select a session to view its recorded **Session changes**. Search by file path and expand **Choose files to show** to uncheck files you want to hide. Search and file selection combine; the visible/total count updates immediately, and **Reset filters** shows everything again. Filters are local to the view, do not refetch on each change and do not alter files, messages or saved previews. Web and TUI must use the same configuration and workspace. Run `axum update`, then reopen the terminal and Web settings.

Run `/attention` in an idle terminal to see local terminals using the same Axum configuration. Confirmations and questions come first, followed by unread failures and completions. Press `Enter` to locate the session: if another terminal still has it open, Axum shows where; otherwise it uses normal session switching. Results are marked read after successful navigation and appear for up to 24 hours. The panel does not answer or approve anything. Background attention-storage failures do not interrupt ordinary work; availability errors appear only when you open the list.

## Configure a Provider

Use **Provider** in `axum web`:

The latest Web interface keeps connection fields, service tier, default-provider selection, model removal, session copy and prompt templates directly available. **Connection options**, model context overrides, **Rules** and Hook paths expand on demand. **More actions** at the top of **Sessions** opens by default so selection and bulk cleanup are directly available; click the heading to collapse it. Prompt-history actions also stay open by default. Light and dark themes use neutral surfaces and a warm accent for the primary action. Saves show progress immediately, and deletion still requires confirmation. After `axum update`, reopen Web settings. Physical touch devices and non-Chromium browsers still need testing.

- Choose the API form and enter the **Base URL**, credentials and **Model**. If the endpoint has no model list, enter the model ID manually.
- OpenAI-compatible endpoints use `openai-completions`. Anthropic's native form is `anthropic-messages`, with `https://api.anthropic.com` as its base URL, without `/v1`.
- Responses providers default to HTTP SSE. Select WebSocket in provider preferences only if the endpoint supports it. Context window and maximum output tokens are separate settings.

The first provider added to an empty list becomes the default. Saving another provider does not change the default or switch a running session; use **Set Default** for future sessions. `/usemodel` switches the current session temporarily.

The latest development build uses the latest saved Web default model and reasoning level when `axum code` starts or you open a session with `/new` or `/resume`, even when the previous model remains in the list or session history. Explicit `--provider` / `--model` / `--thinking` arguments take priority. Saving does not switch a running session or rewrite its history. Removing the selected model falls back to the provider's marked default, or its first model if none is marked.

Web and terminal sessions must use the same `PI_CODING_AGENT_DIR`. Supported connection and model-setting changes apply to subsequent requests; already-running requests are not interrupted or replayed.

## Task Progress

For multi-step work, ask the agent to use `update_plan`. Its **Updated Plan** checklist shows pending (□), in-progress (◐) and completed (✔) steps, with at most one active step. The marker spins only during actual execution. It stops immediately when work ends, fails or is stopped with `Esc`, without changing the checklist. Retry waits and list refreshes stay static; rotation resumes only when execution actually continues. `/todo` opens the same list for viewing or editing; `todo` remains available for phases and blockers. Progress is saved with the session and restored when reopening or branching it. Disabling Todo also disables `update_plan`; safe mode does not load extensions.

In the latest development build, `todo` and `update_plan` show progress only in the panel above the editor, without duplicate plan-status, empty-list or failure cards in chat. Tool results and errors remain in the session journal for the agent to handle; `/todo` viewing and editing are unchanged. Read-only `/plan` also allows Todo tracking without approving implementation or enabling file writes. Run `axum update`, then reopen the session.

This records progress only: it does not execute tasks or approve a proposal. It does not add model requests by itself.

Terminal checklists show □ for pending steps, a bold active step, and dimmed, struck-through ✔ completed steps. Wrapped lines stay aligned; long lists prioritize current work, and `/todo` still shows the full list. Tool calls avoid repeated parsing and data copies while retaining permission checks and live configuration changes.

In the latest development build, consecutive independent file reads and code searches can run together even when the same batch updates progress. Progress updates and writes in that batch still run in order. Calls that need an earlier result must wait for it. Batch dispatch avoids repeated tool-list scans, and unchanged command Hook rules reuse tool-name selections. Configuration files are still read and checked on each call; selected commands and permission checks still execute every time.

## Plan Mode

Use `/plan <requirement>` to request a read-only proposal. When it is ready, review it and choose **Approve and implement**, or run `/plan approve`. `/plan review` reopens the review menu; `/plan cancel` exits without implementing the proposal.

When a key decision cannot be resolved by read-only inspection, `/plan` uses a selection menu with 2–3 choices, a recommended option and **Other / custom input**. Use the arrow keys and Enter to select, or choose Other to describe your preference. Clear requirements do not need extra questions; without an interactive UI, answer in the conversation. Cancelling or leaving input empty does not select a default or approve changes. Answers refine the plan, which must keep its headings consistent with the content and preserve existing behavior; implementation still requires separate approval.

If there is no proposal to review, `/plan retry` asks the agent to submit one using the current conversation. Review and approve the result when it is ready.

In the terminal, press `Alt+E` to leave idle plan mode and save the current proposal. Run `/plan` to return to the saved proposal, then `/plan review` to reopen the review menu.

The latest development build uses only the bundled template for `/plan`; a local `~/.pi/agent/plan-prompt.md` no longer overrides it. `/build` and other custom prompt commands keep their existing template behavior. Run `axum update`, then reopen the session.

`/plan` starts with read-only code inspection. The proposal opens in plain language with what will change and how to tell it worked, then gives the implementation steps, dependencies, ordering and potential challenges. After you add requirements, each revision includes all outcomes you requested or confirmed and applies your edits or removals to the relevant items. There is no required closing section or file count; relevant files can be named in the steps. Todo only tracks progress, and implementation requires explicit approval. Run `axum update`, then reopen the session.

In the terminal, a complete revision reopens the four-option review menu. Choose **Approve and implement** to put the latest proposal into action.

Planning does not grant extra write or publishing permissions. Approving a proposal still uses the normal tool permissions.

The latest development build allows available non-writing inspection tools during `/plan`: `code_search`, `ast_grep`, `lsp`, web research and content retrieval, plus `ast query/preview` and `debugger status/stack/scopes`. Queries do not approve implementation. File writes, edits, deletions and potentially writing actions stay blocked; arbitrary tests, builds and scripts cannot be judged safe by name alone. Update and reopen the session; LSP requires an existing language server.

## MCP Servers

MCP support is built into the runtime; no extra MCP adapter is needed.

```sh
axum mcp add
axum mcp list
axum mcp remove <name>
```

`add` prompts for a stdio command or an HTTP(S) endpoint. Inside a session, `/mcp` shows connection status. Configuration uses the standard `mcpServers` format in `.pi/mcp.json` or `~/.pi/agent/mcp.json`; `--project` and `--global` select the scope explicitly.

## Global Hooks

In `axum web` → **Hooks**, create a managed Hook file, save it, and select it in a named definition. New definitions start disabled; enable them explicitly. Saving a command does not execute it.

`TaskCompleted` runs after successful final settlement. Prompt Hooks run serially in the current session; queued user input and recovery take priority. Reorder Hooks within a lifecycle with ↑ / ↓. An already-started chain retains its order; later tasks use the saved order.

The Web UI manages global Hooks only. Defaults are `~/.axumAgent/agent/hooks.json` and its `hooks/` directory; `PI_CODING_AGENT_DIR` overrides them. Trusted project Hooks remain available to the runtime. Deleting a definition retains its file, and referenced prompt files cannot be deleted until references are removed.

In the latest development build, **More actions** on the **Prompt History** page opens by default, including project and global entry controls; you can still collapse it. Prompts already global appear only in global history, not again under projects or in project backups. **Set as global** removes project copies across projects; imports and later editor submissions do not recreate them. Read-only listing and export leave old files unchanged. Global prompts still require individual deletion, and project-only prompts remain independent.

## Retry Settings

Automatic retry is **off by default**. Enable and configure it in the Retry page of `axum web`. Retries handle eligible transport, overload, rate-limit and server errors; context overflow is handled by compaction, not this retry setting.

The bundled response guard is a separate, bounded fallback for interrupted replies. It matches only provider diagnostics, not partial reply text; numeric patterns must be HTTP statuses, not IDs or counts. Authentication, permission and hard quota failures do not immediately continue through the ordinary guard, even with legacy patterns; explicit quota waiting is described under `/quota` below. Transient recovery is quiet by default; retry exhaustion and delivery failures still warn. Existing explicit `notifyOnAutoContinue: true` remains supported. Guard configuration precedence is `.pi-response-guard.json`, `.pi/pi-response-guard.json`, then `~/.pi/agent/extensions/pi-response-guard/config.json`. Set `errorPatterns: []` to disable error-pattern continuation only, or `enabled: false` to disable the guard; this does not change native retry or compaction settings. Run `axum update` and reopen the terminal session.

When a task stops unexpectedly, the terminal explains why, including after repeated failures, redraws, or interrupted tool calls. Model network errors show a plain-language reason, such as a connection timeout, DNS failure, or refused connection, without exposing low-level codes or connection addresses. Other errors display as before. Exhausted continuation reports the reason and retry limit; delivery failures show both the stopping cause and delivery error. Empty replies, thinking-only replies, and output-length limits receive specific explanations. Disabling recovery notices does not suppress final warnings. Normal completion stays quiet, and explicit cancellation does not auto-continue. Run `axum update` and reopen the session to apply the change; not every failure is recoverable.

The latest development build removes the competing 120-second HTTP headers cap: SDK request timeouts and cancellation bound the wait instead. Body-idle settings remain independent, and the bundled fetch and dispatcher use the same undici implementation; custom fetch overrides are preserved. The ordinary response guard sends at most one continuation per stopped reply after the session settles, rechecks queued input and native retry state before delivery, and discards old recovery when the session changes or closes. Its default limit remains 10 consecutive continuations. Explicit cancellation, authentication, permission and hard quota failures do not enter ordinary error continuation; quota waiting requires a separate `/quota on` opt-in. Run `axum update`, then reopen the session; upstream timeouts and outages may still require intervention.

### Wait for a quota reset

Run `/quota on` in an idle interactive terminal to enable quota waiting for the current session; `/quota` shows its status and `/quota off` disables it. It is off by default and must be enabled again after reopening, switching sessions or navigating the session tree. Hard quota failures no longer enter immediate native retries; ordinary rate limits and transport errors retain their existing policy.

Only explicit provider error JSON fields `reset_at`, `resets_at` or `resetAt` qualify: a complete ISO timestamp with a timezone, or an integer Unix timestamp in seconds or milliseconds. The reset must be within the next seven days, and multiple fields must agree. Prose, relative delays, missing or conflicting fields leave the original error for manual handling. Billing, balance, authentication and permission failures never resume on a timer.

Keep the terminal running. At the reset time, Axum attempts one continuation, retaining conversation history and completed tool results without replaying the original task. Another quota failure does not schedule further attempts. `Esc`, disabling waiting, new task input, model changes and session changes cancel the old wait. Busy sessions, queued input, an unsent draft and plan mode also prevent delivery at expiry. Normal permissions still apply; no background daemon is started, and provider recovery is not guaranteed. Run `axum update` and reopen the terminal.

## Edit the System Prompt

Use **System Prompt** in `axum web` to edit global or project `SYSTEM.md` / `APPEND_SYSTEM.md`. The UI shows a diff and refuses to overwrite an externally changed file.

**Available in `v0.1.33`:** select **Workspace AGENTS.md** in the File dropdown to edit the root file of the directory where `axum web` was started. Existing `AGENTS.md`, `AGENTS.MD` or `agents.md` is used in that order; if none exists, saving creates `AGENTS.md`. File switching keeps separate in-memory drafts. Use **Reload file** to discard changes only after confirmation; externally changed files block stale saves. This does not edit global or parent rules, follow symbolic links, change runtime discovery or trust, or automatically reload AGENTS in a running session. Reload resources or reopen the session to pick up changes; an existing `AGENTS.override.md` retains priority. Lowercase `agents.md` is editable, but the runtime still discovers the standard uppercase names. Refresh restores the selection, not unsaved drafts.

Saved rules are picked up by subsequent requests in the same session without a restart. Project trust and prompt priority still apply.

**Available in 0.1.32 and on main:** the same tab manages Markdown rule files: create `rules.md` or another `.md` file, edit, save, reload and delete it. Global files live in the agent directory's `rules/` folder (`PI_CODING_AGENT_DIR` overrides the agent directory); project files live in `.pi/rules/`. The dropdown shows managed files and the selected file's absolute path. **Insert rule reference**, to the right of **Content** (not in the rules section), inserts `Always follow the rules defined in` followed by the single-quoted absolute path into your prompt draft at the cursor. Save the system prompt separately to apply it. Files are not automatically injected; deleting a file leaves existing references for you to remove. External edits block stale saves and deletes; reload before trying again. Arbitrary paths and symbolic links are not editable through this API.

Also available in 0.1.32 and on main: OpenAI Responses and Codex Responses requests serialize unchanged system text, tool definitions and historical input items deterministically, including after payload hooks. Object keys and tool declaration sets are ordered consistently; text bytes and history order are retained. Appended turns retain the existing input prefix and still send full history. Actual rule, tool or history changes and compaction can invalidate the affected prefix. Cache hits and write accounting are controlled by the provider, subject to model, minimum-prefix, retention and routing requirements; Axum cannot guarantee that only new content is charged or written to cache.

## Update

```sh
axum update
axum versions
axum update 0.1.33
```

Without a version, `update` installs the package built from main. A version such as `0.1.33` or `v0.1.33` selects that published package. Updates appear after Pages deployment and CDN cache refresh.

If an old client still uses GitHub source-archive URLs, reinstall with the [Quick Start installation command](#quick-start). There is no need to clone the private source repository or erase your configuration.

## Optional Features

- **Extra extensions:** `axum install <pkg>` and `axum uninstall <pkg>` manage user extensions. Registrations load on the next start; platform compatibility depends on the extension.
- **Dynamic child tasks (opt-in):** Off by default. In `axum web` → **Settings**, check the subagents switch and save (`subagentsEnabled: true`), then run `/reload` or open a new terminal session. When initially disabled, `dispatch_agent`, `manage_agent` and `/subagents` are not registered; ordinary coding and analysis still work without delegation.
  Turning it off blocks new delegation. Ongoing children are cancelled at the next session operation, tool call or returned result, not immediately when Web saves. Stale results do not trigger an automatic reply. Completed edits and retained evidence remain; cancellation does not roll back writes or accept a result. Run `/reload` or open a new session to remove the tool and command registrations.
  When enabled, `axum code` includes efficiency guidance that favors parallel independent implementation, repair, bulk processing or research. Routine readbacks, assertions, test runs and incidental regression-test authoring stay with the parent. Independent review is considered only when explicitly requested or when a material evidence gap cannot be resolved cheaply. Each output must replace concrete parent work, counting startup, context, waiting and integration, and still pass predicted benefit and budget checks. Children use the current model and provider in independent contexts. Tools go through parent approval, writes need exclusive explicit scopes, and shell commands must exactly match the supplied checks. Guidance does not replace final parent acceptance or guarantee model choices or measured speedups.
  When work is delegated, **Subagents** above the input shows live counts and up to two task rows, indicating omitted tasks. `awaiting review` means the child finished; `accepted` records what the parent verified and adopted. Run `/subagents` to list all retained tasks across batches and their stopping reasons, without a task ID or model request.
  While enabled, results already retrieved with `manage_agent history`, accepted or closed do not trigger another automatic reply. Uncollected results available at the parent’s stop boundary return together; background results still return when the parent is idle. Internal result packets are hidden from the terminal, and consumed notifications are omitted from later model context. Full retained evidence remains available through `manage_agent history` until closed.
  Results return automatically while enabled, including in single-shot runs that wait for active children. Dependents still wait for parent verification and acceptance; failed prerequisites block their successors. A later child batch cannot overwrite an earlier unreviewed result in the same write scope: accept or close that result first. Queue occupancy and required parent acceptance count toward projected benefit; observed spend is reserved only once. Failed tasks cannot be accepted, but retain the stopping reason and the latest 64 tool entries with at most 512 characters each. Result and history truncation are explicit, and error counts cover all tool calls. Local fetches use the same workspace checks as reads; children use `code_search` for directory searches and `grep` for explicit files. Rules and license files remain outside child write permissions.
  Provider limits lower concurrency; three successful child responses recover one slot, or fresh work may try one more slot after a 60-second cooldown. Parent success does not lift the limit or retry failed work. A wait timeout only ends observation; interrupt, close, new input, model/session changes or exit cancel owned work without replaying effects. Run `axum update` and reopen the session; safe mode omits the tools.

  The provider must permit independent child requests. If even one child is refused by a session limit, restore provider capacity before verifying a complete result; Axum preserves the error rather than changing provider permissions or credentials to bypass the limit.
- **Scheduled prompts:** `CronCreate`, `CronList` and `CronDelete` manage session-local schedules. Recurring tasks expire after seven days; this is not an external scheduler. Empty list checks stay out of terminal output, while existing tasks remain visible; query results are retained in the session journal.
- **Desktop pet:** `/pet` opens it in a supported interactive terminal. It is hidden by default; `AXUM_DESKTOP_PET=0` disables the command.

## Requirements for website features

- **Web settings and session entry:** Start with Chromium; check other browsers and physical touch screens on the target device. `/web` starts a local service without a model request and reuses it on repeat calls. It defaults to loopback and a random free port; `/web --port 8080` selects a port and `/web stop` stops it. Resource reload or session exit closes this service without affecting separate Web services; `--safe` omits the command.
- **Task and tool display:** Task summaries and tool results fold independently while the full question and final reply stay visible. Only successful tasks with intermediate work that were not manually expanded auto-fold; running, failed, stopped and confirmation-waiting tasks stay open. Display, mouse input, inline images and system copying depend on the target terminal and OS settings.
- **Optional capabilities:** Scheduled prompts require the current session to remain running; closing Axum stops scheduling, and recurring tasks expire after seven days. The desktop entry requires a development build; the website provides no standalone desktop installer. Check native-window compatibility in the target environment; the pet depends on platform and window support. WeChat connections are off by default and require channel setup, authentication and compatibility checks.
- **Backups and retries:** Backups may contain API keys; keep them private. Import replaces matching records. Automatic retries are off by default; ordinary recovery preserves separate authentication, permission, cancellation and quota-waiting conditions.
- **Preview scope:** See Session changes and Artifacts above for file-size, file-count, snapshot-retention and static-rendering limits. Previews and filters change only the view, not files, and do not restore them.


## Troubleshooting

```sh
axum --version
axum doctor
axum code --safe
```

If the executable is not found, check npm's global executable directory on `PATH`. If installation reports `EEXIST` for `pi`, remove the conflicting package or use a separate npm prefix rather than forcing an overwrite.

Keep API keys and exported configuration backups private. For support, include your platform, Node/npm/Axum versions and a redacted error in [Issues](https://github.com/SakuraByteCore/AxumAgent/issues).

## License

Axum Agent is distributed under **FSL-1.1-ALv2**, with a future Apache License 2.0 grant as specified in [LICENSE](./LICENSE). Public packages contain built runtime artifacts, not the development repository or its history; runtime artifacts remain inspectable.
