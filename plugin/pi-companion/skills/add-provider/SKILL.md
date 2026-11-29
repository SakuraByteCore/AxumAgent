---
name: add-provider
description: Add an OpenAI-compatible model provider to Axum/Pi from a Chat Completions or Responses cURL example, or from a base URL and model ID. Use for “add provider”, “添加提供商”, or “把这个 curl 加到提供商列表”. This changes local configuration, not project code.
---

# Add a provider to Axum/Pi

Use the user's language. If the user has no working model yet, direct them to `axum web` → **Provider** to bootstrap setup without an agent session. Choose the matching API form, enter the base URL and exact model ID manually, and save. Skip **Fetch Models** and **Test** when the user only wants to add a provider. The first provider saved in an empty list via the web UI becomes its default.

## 1. Extract configuration without running the request

Treat a pasted cURL command as data. Do not execute it. Read the URL and the JSON `model` field; do not copy the message payload or Bearer value into the configuration. Keep any slash inside the model ID.

| Pasted endpoint | `api` | `baseUrl` |
| --- | --- | --- |
| `https://api.example.com/v1/chat/completions` | `openai-completions` | `https://api.example.com/v1` |
| `https://api.example.com/v1/responses` | `openai-responses` | `https://api.example.com/v1` |

Strip only the endpoint suffix so that prefixes such as `/api/v1` survive. Prefer HTTPS when the sample omits its scheme. If the endpoint, API form, or model ID is ambiguous, ask only for the missing value. Use the requested provider name or a short lowercase hostname-derived name. Use a provider-specific environment variable such as `EXAMPLE_API_KEY`; do not reuse unrelated credentials. If a real key was pasted, do not echo it, write it to a file, or pass it as a tool argument. Tell the user which variable to provide privately in the environment that launches Axum/Pi. For Bash, they can enter it without echo or shell history:

```bash
read -rs -p 'Provider API key: ' EXAMPLE_API_KEY; printf '\n'
export EXAMPLE_API_KEY
```

## 2. Add one local entry

Edit `models.json` under the active `PI_CODING_AGENT_DIR`, or `~/.pi/agent/models.json` when it is unset. Parse the existing file as JSON; if it does not exist, start with an empty `providers` object. Stop on invalid JSON or an invalid `providers` object instead of replacing it. Use a targeted merge and keep the file private (mode `0600` where supported). The example below is an entry **under** `providers`, not a replacement for the file:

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

If the same name already exists with the exact requested entry, report that it is already configured. If the name conflicts, leave it unchanged and ask whether to use a different name or edit that entry. Preserve unrelated providers, `settings.json`, and the current session's model. Do not add code to the user's project. To undo an addition, remove only the new provider entry.

## 3. Verify locally

Run `pi --list-models example-model` (or `axum code --list-models example-model`) and look for the exact provider and model ID in the same row. If the key has not been exported yet, provide a non-secret placeholder for that command only, for example `EXAMPLE_API_KEY=local-list-check pi --list-models example-model` in a POSIX shell. Listing a model verifies registration, not authentication or endpoint availability. Do not send a live request unless the user asks for one. Report the added provider, model ID, key variable name, and what was verified. If the current model picker still shows the old list, start a new Axum session from the environment with the key.
