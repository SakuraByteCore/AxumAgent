# One-shot subagent runtime

## Dispatch disabled

`dispatch_agent` is not registered in the current runtime. The tool-call hook also blocks stale dispatch requests before execution, whether they explicitly name `controlled-pi`, omit the backend or contain a task batch. `AXUM_SUBAGENT_DISPATCH=1` no longer enables dispatch, and restored tool selections cannot register it. `/dispatch`, `/orchestrate`, `/agent` and agent presets only notify without starting work. `/quick` stays inline; `/agents` and `manage_agent` remain available for inspection and management. Run `axum update` and reopen the session to load the change; running sessions are not hot-patched. Do not retry dispatch or bypass it through aliases, tools or external processes.

The following sections describe the retained internal worker implementation and historical permission/lifecycle contracts, not currently available dispatch capabilities.

## Task decomposition and handoff

The parent splits work by deliverable and dependency, not by file count or a fixed roster. Simple or tightly coupled work stays inline; one bounded specialist can help while the parent advances something distinct. Start ready independent lanes in one `tasks` array. Carry verified prerequisite outputs forward before starting dependent lanes. Choose the narrowest useful role: `explorer` for local evidence, `librarian` for external sources, `oracle` for decisions or diagnosis, `designer` for UI, or `fixer` for implementation and verification.

Each child starts a one-shot context with no parent conversation history. Keep `task` as the task summary and use optional `handoff` to pass `goal`, `deliverable`, and a nonempty `acceptanceCriteria` list. Add `context` for interfaces and prerequisite results, `constraints` for non-goals, `references` for paths or URLs, and `reportFormat` when a report needs a particular shape. The child reports evidence for each check, blockers and unchecked items. Legacy free-text tasks still work; do not combine `handoff` with raw `agentArgs`. Use `outputSchema` separately when the response must be machine-readable. A handoff never grants tools, file access or shell authorization.

The parent collects all required results, inspects scoped changes and failure/partial evidence, remediates conflicts or defects, and runs unified verification before claiming delivery. Child reports are evidence, not proof of integrated correctness. Parent coding remains available. This is advisory model policy, **not a deterministic scheduler** or a guarantee that a model will choose a particular decomposition. Recursive delegation and legacy supervisor bypasses are excluded.

## Live parent tool bridge and permissions

Tool-dispatched workers use the live parent `ExtensionToolContext.executeTool` bridge. In default scoped mode, verified builtin/read/search/web/LSP tools re-enter parent validation, hooks and approval. In explicit **`fullTools:true` mode**, every active parent tool except `dispatch_agent` is inherited, including custom file tools, shell, web, MCP, code analysis, memory, Todo and management tools. Tool schemas, prompt snippets, guidelines, results and progress callbacks are preserved. Missing proxies never fall back to raw mutation. Automatic/custom child extension discovery remains disabled.

In scoped mode, omitting `writeScope` means read-only. Writable scoped dispatch requires explicit owned paths inside cwd and the live bridge. `write`/`edit` targets are canonically checked, including symlink resolution; out-of-scope targets and dangling symlinks fail closed. Overlapping child write scopes reject; terminal execution releases ownership. Parent revocation, replaced/disposed contexts, shutdown and inactive/closed child capabilities invalidate access. Legacy SDK or slash-command contexts without the live bridge remain read/search-only; writable requests fail visibly.

Full mode holds a workspace-wide exclusive child lock and uses the same parent-approved commands without an extra child command allowlist. Do not combine `fullTools:true` with `writeScope` or `testCommands`; ambiguous combinations are rejected before startup. Choose scoped mode with disjoint owned paths for concurrent writers.

Children inherit the parent's current effective settings (including in-memory overrides) and system prompt at dispatch time, including project instructions and skill descriptions. Explicit child system-prompt/resource flags remain supported. Conversation history is not copied; child capability lists and recursive-dispatch restrictions remain authoritative. Session-level tools run in the parent context, not a separate child UI, memory store, Todo panel or scheduler.

Workers have no shell by default. `testCommands` requires explicit `writeScope` and the live bridge, authorizes **only exact command strings**, and still passes each execution through parent hooks/approval. It takes a workspace-wide exclusive child lock. Put the required checks in the task and pass their exact shell strings in `testCommands` if child execution is authorized; describing a check in prose alone does not grant shell access.

These guards are **not an OS, shell or filesystem sandbox**. Approved test/repository code runs with parent host permissions; exact command matching does not constrain that code’s effects. Reads are not confined to cwd. Path checks do not guarantee protection against hardlinks or hostile concurrent filesystem mutation/TOCTOU. The parent must coordinate its own writes and authorize code execution deliberately; child locks do not serialize parent edits. Use separate OS isolation for untrusted code, not a claim that this bridge provides it.

## Lifecycle and compatibility

`manage_agent` supports **history / status / wait / interrupt / close**. History queries persisted results in the current workspace; old unfinished records become `unknown_after_restart`, never resumed workers. Wait expiry observes state and never cancels work. Interrupt stops the current task; close explicitly tears down the child. New requirements require a new incremental dispatch after inspecting existing effects: no send/resume/rebase or automatic replay. Cancellation partial evidence is not successful completion; writes are not automatically rolled back.

Cancellation is reported separately from provider or tool failure. `runtimeResult.cancellationReason` identifies a local stop (for example `interrupt`, `close`, or `session-reload`). Keep the originating session open while the worker runs: quitting, reloading, or replacing it stops its workers. Before redispatching, check the task record and any existing file changes.

In the terminal, `/agents` shows up to 12 recent tasks from the current session, with IDs, states, elapsed time when available, and task previews. It does not call the model or start any work.

`/agents` and `/dispatch` are reserved built-in commands. Matching custom `*-prompt.md` files in `~/.pi/agent/` are ignored for command registration, regardless of letter case; use a different filename for the custom command. The files are not edited or removed. With dispatch disabled, `/dispatch` still shows the disabled notice and does not run the template.

`manage_agent` normally waits for every selected task. For independent results, use `{"action":"wait","batchId":"build","waitFor":"any"}` to return as soon as any target is terminal (including failure or cancellation). The response includes all selected records. Inspect the terminal records, then wait again on still-running IDs with `{"action":"wait","agentIds":["user-2","user-3"],"waitFor":"any"}`. Do not mix `agentIds` with `agentId` or `batchId`. This lets the parent use a finished result without waiting for unrelated work.

Child tasks have no execution timeout. A wait timeout only ends observation. `/agent` is disabled and starts no task. `/dispatch` and `/quick` guide the parent to dispatch when enabled; `/quick` has no implicit time budget. Legacy slash contexts without a live bridge do not grant mutation or shell execution.

Managed policy **v1–v6 migrates to v7**, replacing the managed policy while preserving surrounding custom text. Historical session data is neither deleted nor replayed. Legacy supervisor extension/package aliases remain blocked; no second model dispatch tool is introduced.

## Verification boundaries

Validate the compiled production dispatch/runner path, current-model/auth selection, one-shot lifecycle, parent hook/provenance forwarding, scope rejection, exact-command authorization, revocation and no-bridge read-only failures. Include policy migration fixtures for v1–v6 and preservation of custom text. Offline SDK/provider fixtures establish only the exercised contracts; they do not prove live-provider end-to-end success or OS isolation. Historical Codex source comparisons in [subagent-contract.md](subagent-contract.md) are labeled superseded where they discuss older Axum behavior.
