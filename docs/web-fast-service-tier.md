# Web Fast service tier

Run `axum web`, open **Provider → Preferences → Fast service tier**, and save the provider. **Off** is the default. **Fast** sends `service_tier: "fast"`; **Ultrafast** sends `service_tier: "ultrafast"`. Only OpenAI Chat and Responses providers can select a tier. The provider must support the exact value; selecting it does not guarantee higher throughput.

## Implementation

Axum stores the model IDs for each provider in `axum.json`. Existing `fastModels` arrays retain their meaning; `ultrafastModels` stores the new tier. This change does not add fields to Pi's `models.json`. A provider save applies the tier to all the models in the form; changing the tier or renaming the provider removes the old assignment. Off stops Axum from injecting `service_tier` without removing a value supplied by another component.

`npm run code` (`axum code`) and `axum chat` share the same request hook. If the Web settings page and the running session use the same agent directory, saving a tier takes effect on the next request for that provider and model. No restart is needed for a session already running this version. Requests already sent are not modified. Axum sends the literal tier rather than substituting `priority`. An incompatible SDK payload hook fails explicitly.

`GET /api/config` adds `fastTier` alongside the legacy `fastMode` boolean (true only when all models are Fast). `POST /api/save` accepts optional `fastTier` (`off`, `fast`, `ultrafast`); requests with only `fastMode` retain their previous interpretation. No endpoint or legacy field was removed.

## Verification and rollback

The original verification covered the Web form, SDK retries, and the packaged `axum chat` host, but did not cover the `npm run code` entry point. The Web hint incorrectly described the tier as Web-chat-only; the terminal already used the same request hook.

A follow-up test saved each tier through the Web API while one `npm run code` RPC session stayed active. For both Chat and Responses, the first request after each save carried the expected sequence: omitted → `fast` → `ultrafast` → omitted. The test initially mistook an intermediate retry event for turn completion; disabling retries in the fixture isolated the first request after each save. The original 50 targeted tests and Web host integration also passed against local mock upstreams. No real provider was contacted.

To stop sending Ultrafast, save **Fast** or **Off**. Rolling back the implementation preserves existing `fastModels` preferences; the previous version ignores `ultrafastModels`.
