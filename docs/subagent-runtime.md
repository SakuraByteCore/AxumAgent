# One-shot subagent runtime

## Default: controlled-pi

`dispatch_agent` is the only model-callable dispatch entry. Dispatch is off by default; enable it explicitly with `AXUM_SUBAGENT_DISPATCH=1` before startup. Omitted backend selects **controlled-pi**, using the bundled Pi SDK and the current main-agent model/provider authentication. No Docker, new API key, external CLI, separate login or deployment setup is required. Retired OAR/Codex/Claude backend requests fail rather than silently starting a different runtime.

Each dispatch is an independent one-shot context, not a fork of parent conversation history. Package the complete goal, necessary source/context, owned paths, non-goals, input/output interfaces and acceptance checks. Historical tasks are not automatically replayed.

## Delegation policy

For worthwhile work with **two or more independent file/module/verification lanes**, dispatch early, then keep the parent on the critical path. Assign shared files to one owner, give each writable child explicit `writeScope`, and hold dependent consumers until prerequisite evidence is available. Simple or tightly coupled work stays inline; do not delegate merely to increase task count.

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

In the terminal, `/agents` shows up to 12 recent tasks from the current session, with IDs, states, elapsed time when available, and task previews. It does not call the model or start any work.

`manage_agent` normally waits for every selected task. For independent results, use `{"action":"wait","batchId":"build","waitFor":"any"}` to return as soon as any target is terminal (including failure or cancellation). The response includes all selected records. Inspect the terminal records, then wait again on still-running IDs with `{"action":"wait","agentIds":["user-2","user-3"],"waitFor":"any"}`. Do not mix `agentIds` with `agentId` or `batchId`. This lets the parent use a finished result without waiting for unrelated work.

Child tasks have no execution timeout. A wait timeout only ends observation. `/agent` is disabled and starts no task. `/dispatch` and `/quick` guide the parent to dispatch when enabled; `/quick` has no implicit time budget. Legacy slash contexts without a live bridge do not grant mutation or shell execution.

Managed policy **v1–v6 migrates to v7**, replacing the managed policy while preserving surrounding custom text. Historical session data is neither deleted nor replayed. Legacy supervisor extension/package aliases remain blocked; no second model dispatch tool is introduced.

## Verification boundaries

Validate the compiled production dispatch/runner path, current-model/auth selection, one-shot lifecycle, parent hook/provenance forwarding, scope rejection, exact-command authorization, revocation and no-bridge read-only failures. Include policy migration fixtures for v1–v6 and preservation of custom text. Offline SDK/provider fixtures establish only the exercised contracts; they do not prove live-provider end-to-end success or OS isolation. Historical Codex source comparisons in [subagent-contract.md](subagent-contract.md) are labeled superseded where they discuss older Axum behavior.
