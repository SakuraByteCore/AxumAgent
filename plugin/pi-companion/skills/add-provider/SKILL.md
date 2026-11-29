---
name: add-provider
description: Add an OpenAI-compatible provider to Axum/Pi from cURL or a base URL and model ID. Also use when a configured provider fails with “no API key available”. Trigger phrases include “添加提供商” and “把这个 curl 加到提供商列表”. Only changes local configuration, not project code.
---

# Add a provider to Axum/Pi

Use the user's language. If there is no working model for a skill session, open `axum web` → **Provider**. Choose the matching API form, enter the base URL and exact model ID manually, supply the credential privately, and save. Skip **Fetch Models** and **Test** for add-only requests. The first provider saved in an empty list via the web UI becomes its default.

## 1. Extract the provider and credential source

Read a pasted cURL as data; do not run it. Keep the full JSON `model` value, including any `/`. Strip only the endpoint suffix; preserve prefixes such as `/api/v1`. Use HTTPS when the scheme is omitted. If the API form, endpoint, or model ID is ambiguous, ask only for the missing value.

| Pasted endpoint | `api` | `baseUrl` |
| --- | --- | --- |
| `https://api.example.com/v1/chat/completions` | `openai-completions` | `https://api.example.com/v1` |
| `https://api.example.com/v1/responses` | `openai-responses` | `https://api.example.com/v1` |

Take the provider name from the request or derive a short name from the hostname. A Bearer header means the user supplied a credential; it does not mean Pi can read it. Keep only the provider-specific environment variable reference (for example, `$EXAMPLE_API_KEY`). Do not echo the key, write it to disk, add it to source control, or put it in command-line arguments. Do not ask the user to paste the key into chat again.

## 2. Register the model without switching defaults

Edit `models.json` under the active `PI_CODING_AGENT_DIR`, or `~/.pi/agent/models.json` when unset. Parse existing JSON first. If the file or `providers` field is missing, initialize it; if its shape is invalid, stop rather than overwriting it. Use a targeted merge and keep the file private (mode `0600` where supported). This is an entry **under** `providers`, not a replacement for the file:

```json
{
  "example": {
    "baseUrl": "https://api.example.com/v1",
    "api": "openai-completions",
    "apiKey": "$EXAMPLE_API_KEY",
    "models": [{ "id": "group/example-model" }]
  }
}
```

If the requested name, endpoint, API form, and model already match, leave the record intact and proceed to verification. For a conflicting name, ask whether to use a different name or edit it. Preserve unrelated providers, `settings.json`, and the current session's model. To undo an addition, remove only the new entry. For an existing provider that reports `no API key available`, skip the write and diagnose the credential in Step 3.

## 3. Check credentials in the launch environment

Verify registration by checking the exact provider, API form, endpoint, and model ID in the parsed config without printing credential fields. Then run `axum code --safe --offline --list-models example-model` from the same environment that will launch Axum. Look for the exact provider and full model ID in the same row. Do not inject a placeholder when checking the user's setup. If the row is absent, check whether the configured credential is available without printing it. If the key is set but the row is still absent, recheck the config directory and model ID. If the row appears only in a subprocess with a temporary key, the running session still needs its own credential.

When the key is missing, report **registered; credential not available in this environment**. For Bash, use the following in the same terminal that will launch Axum. Substitute the actual variable, provider name, and model ID. `read -rs` reads without echo and keeps the key out of shell history. An export affects new child processes only, not an Axum session that is already open.

```bash
read -rs -p 'Provider API key: ' EXAMPLE_API_KEY &&
printf '\n' &&
export EXAMPLE_API_KEY &&
axum code --provider example --model group/example-model
```

Report registration and credential readiness separately. A listed model means the launch environment can resolve a credential, not that the server accepts it. Do not send a live request unless the user asks. If a requested test succeeds, report that result separately and specify whether it used only a temporary key. Never change the global default as part of this flow.
