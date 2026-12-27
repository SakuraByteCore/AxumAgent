# Fast service tier

Run `axum web`, open **Provider → Preferences → Fast service tier**, and save the provider. **Off** is the default. **Fast** sends `service_tier: "fast"`; **Ultrafast** sends `service_tier: "ultrafast"`. Only OpenAI Chat and Responses providers can select a tier. The provider must support the exact value; selecting it does not guarantee higher throughput.

## Terminal status

The built-in `/fast` command has been removed. Use the Web settings to change the tier. In the wide status layout, the active model's `Off`, `Fast`, or `Ultrafast` label appears under `SPEED`. In the compact layout, the User-Agent and tier share the main status row when all fields fit. Otherwise, the User-Agent moves to the left of the second row and the tier moves to the right. The tier is hidden if it cannot fit beside the full User-Agent. The label follows the active model even if the thinking level is hidden. When the Web settings and terminal share an agent directory, a saved tier updates the status bar automatically, even while the terminal is idle.

## Implementation

Axum stores the model IDs for each provider in `axum.json`. Existing `fastModels` arrays retain their meaning; `ultrafastModels` stores the new tier. This change does not add fields to Pi's `models.json`. A provider save applies the tier to all the models in the form; changing the tier or renaming the provider removes the old assignment. Off stops Axum from injecting `service_tier` without removing a value supplied by another component.

`npm run code` (`axum code`) uses the shared request hook. If the Web settings page and the running session use the same agent directory, saving a tier takes effect on the next request for that provider and model. No restart is needed for a session already running this version. Requests already sent are not modified. Axum sends the literal tier rather than substituting `priority`. An incompatible SDK payload hook fails explicitly. The browser `axum chat` launcher has been removed in the current development change.

`GET /api/config` adds `fastTier` alongside the legacy `fastMode` boolean (true only when all models are Fast). `POST /api/save` accepts optional `fastTier` (`off`, `fast`, `ultrafast`); requests with only `fastMode` retain their previous interpretation. No endpoint or legacy field was removed.

## Verification and rollback

The original verification covered the Web form, SDK retries, and the packaged `axum chat` host, but did not cover the `npm run code` entry point. The Web hint incorrectly described the tier as Web-chat-only; the terminal already used the same request hook.

A follow-up test saved each tier through the Web API while one `npm run code` RPC session stayed active. For both Chat and Responses, the first request after each save carried the expected sequence: omitted → `fast` → `ultrafast` → omitted. The test initially mistook an intermediate retry event for turn completion; disabling retries in the fixture isolated the first request after each save. The original 50 targeted tests and Web host integration also passed against local mock upstreams. No real provider was contacted.

### Terminal status change

`20eed08299e2ab0c40aaf702dfdce39104a1f269` introduced the separate `/fast` registration in `pi-companion`. The terminal now uses a read-only bridge from the existing preload, so the status bar and request hook resolve the tier using the same provider/model lookup. Quota queries, the Web API, and the configuration format are unchanged.

On Termux, an isolated interactive `axum code` session showed `/balance` but not `/fast` in the startup command list. A local quota fixture confirmed that Web saves appeared on redraw (`Off` → `Fast` → `Ultrafast` → `Off`) and that switching models away and back restored their respective labels. Initial PTY checks needed to handle project trust, include `originalName` on Web edits, and send Enter after the model command reached the editor. The build and 206 targeted tests passed, including the packaged Web host with local mock upstreams. The full suite and live providers were not tested.

Follow-up: the uncommitted status-bar change prefixed the Off label with `Fast:`. Removing that prefix only changes the label. The 62 status-bar and quota tests passed; an isolated Termux session showed all three labels and kept the quota and user-agent columns fixed. The full suite was not rerun. To undo just this follow-up, restore the previous label in the renderer, test, and documentation.

### Automatic refresh while idle

The uncommitted terminal status implementation only reread the tier during rendering. The earlier check resized the window, so it missed that an idle terminal could stay on the old tier after a successful Web save. The status bar now watches `axum.json` in the shared agent directory and queues a redraw. Watching the directory survives atomic replacement; if the watch cannot start, a 250 ms file poll takes over. The session releases the watch on shutdown.

On Termux, the baseline stayed on `Off` for the full 1.2-second observation after a Web save to `Fast`; resizing showed the saved tier. With the fix, the same idle terminal updated after each Web save (`Off` → `Fast` → `Ultrafast` → `Off`) and after file replacement and subsequent writes, without input or resize. The six redraws were observed 33–39 ms after saving, with quota and UA columns unchanged. The 81 targeted checks passed, covering watcher cleanup, fallback when the directory is absent at startup, and SDK tier injection. The full suite and live providers were not tested.

To roll back only automatic refresh, revert the watcher and its lifecycle wiring. The tier will still follow config on the next ordinary redraw; no saved settings change.

### Terminal tier colors

The status bar uses the active Pi theme's `muted`, `success`, and `accent` colors for `Off`, `Fast`, and `Ultrafast`. Only the tier label is colored, and its width is measured without escape codes. The 65 status-bar and quota tests passed. An isolated Termux session with the bundled dark theme confirmed three distinct foreground colors, immediate updates while idle, and unchanged quota and UA columns. Other themes were not checked in a live terminal. To roll back only the colors, remove the tier styling and retain the labels and config watcher.

### Previous tier placement beside thinking

The status renderer adds the tier only after the existing status labels have been fitted. The tier goes beside the thinking level without changing the metrics row or the saved settings.

On Termux, an isolated `axum code` session with a local quota fixture showed `high · Off`, `high · Fast`, and `high · Ultrafast` after config changes while idle. At 30 columns it kept the model and context labels; restoring 100 columns restored the tier. All 89 targeted status-bar, quota, history, and Fast tier tests passed. No live provider or other platform was tested. To roll back the placement, revert the status renderer change and its layout assertions; no configuration migration is needed.

To roll back only this terminal change, revert the command removal, read-only bridge, and status-bar changes together. No configuration migration is required.

To stop sending Ultrafast, save **Fast** or **Off**. Rolling back the implementation preserves existing `fastModels` preferences; the previous version ignores `ultrafastModels`.
