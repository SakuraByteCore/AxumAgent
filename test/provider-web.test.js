import "./helpers/isolated-home.js";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { startProviderWeb } from "../src/provider-web.js";

async function readWebToken(url) {
  const html = await (await fetch(url)).text();
  return JSON.parse(html.match(/const token=("(?:[^"\\]|\\.)*")/)[1]);
}

function webFetch(input, options = {}) {
  const url = new URL(input);
  const headers = new Headers(options.headers);
  headers.set("connection", "close");
  if (url.searchParams.has("token")) {
    headers.set("x-axum-token", url.searchParams.get("token"));
    url.searchParams.delete("token");
  }
  return fetch(url, { ...options, headers });
}

test("provider web fetches models and saves default config", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-agent-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  const mock = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/v1/models") {
      assert.equal(req.headers.authorization, "Bearer test-key");
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "mock-a" }, { id: "mock-b" }] }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => mock.listen(0, "127.0.0.1", resolve));
  const mockPort = mock.address().port;

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    const modelsRes = await webFetch(`${base}/api/models?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: `http://127.0.0.1:${mockPort}/v1`, apiKey: "test-key" }),
    });
    assert.equal(modelsRes.status, 200);
    assert.deepEqual((await modelsRes.json()).models, ["mock-a", "mock-b"]);

    const saveRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: `http://127.0.0.1:${mockPort}/v1`, apiKey: "test-key", model: "mock-b", name: "localmock", maxTokens: 64000, reasoningEffort: "medium" }),
    });
    assert.equal(saveRes.status, 200);
    const modelsJson = JSON.parse(fs.readFileSync(path.join(agentDir, "models.json"), "utf8"));
    assert.equal(modelsJson.providers.localmock.models[0].id, "mock-b");
    assert.equal(modelsJson.providers.localmock.models[0].contextWindow, 128000);
    assert.equal(modelsJson.providers.localmock.models[0].maxTokens, 64000);
    assert.equal(modelsJson.providers.localmock.models[0].reasoning, true);
    assert.deepEqual(modelsJson.providers.localmock.models[0].thinkingLevelMap, { off: null, minimal: "minimal", low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" });
    assert.equal(modelsJson.providers.localmock.apiKey, "test-key");
    const settingsJson = JSON.parse(fs.readFileSync(path.join(agentDir, "settings.json"), "utf8"));
    assert.deepEqual(settingsJson, { defaultProvider: "localmock", defaultModel: "mock-b", defaultThinkingLevel: "medium" });

    const configRes = await webFetch(`${base}/api/config?token=${token}`);
    assert.equal(configRes.status, 200);
    const configJson = await configRes.json();
    assert.equal(configJson.defaultProvider, "localmock");
    assert.equal(configJson.defaultModel, "mock-b");
    assert.equal(configJson.defaultThinkingLevel, "medium");
    assert.deepEqual(configJson.providers[0].models, ["mock-b"]);
    assert.deepEqual(configJson.providers[0].modelConfigs, [{ id: "mock-b", contextWindow: 128000, maxTokens: 64000, reasoning: true, reasoningEffort: "medium", default: true }]);
    assert.equal(configJson.providers[0].hasApiKey, true);
    assert.equal(configJson.providers[0].apiKey, "test-key");

    const editRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: `http://127.0.0.1:${mockPort}/v1`, apiKey: "test-key", models: [{ id: "mock-b", reasoningEffort: "low" }, { id: "mock-a", default: true }], name: "localmock", originalName: "localmock", maxTokens: 32000 }),
    });
    assert.equal(editRes.status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(agentDir, "settings.json"), "utf8")), settingsJson);
    const editedConfigRes = await webFetch(`${base}/api/config?token=${token}`);
    assert.equal(editedConfigRes.status, 200);
    const editedConfig = await editedConfigRes.json();
    assert.equal(editedConfig.defaultModel, "mock-b");
    assert.equal(editedConfig.defaultThinkingLevel, "medium");
    assert.equal(editedConfig.providers[0].defaultModel, "mock-a");
    assert.equal(editedConfig.providers[0].modelConfigs[0].reasoningEffort, "low");

    const setDefaultRes = await webFetch(`${base}/api/providers/default?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "localmock", model: "mock-a" }),
    });
    assert.equal(setDefaultRes.status, 200);

    const promptRes = await webFetch(`${base}/api/system-prompt?token=${token}&scope=global&mode=append`);
    assert.equal(promptRes.status, 200);
    const promptJson = await promptRes.json();
    assert.equal(promptJson.path, path.join(agentDir, "APPEND_SYSTEM.md"));
    assert.equal(promptJson.content, "");

    const diffRes = await webFetch(`${base}/api/system-prompt/diff?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope: "global", mode: "append", content: "Be useful.\n", baseHash: promptJson.hash }),
    });
    assert.equal(diffRes.status, 200);
    assert.match((await diffRes.json()).diff, /\+Be useful\./);

    const savePromptRes = await webFetch(`${base}/api/system-prompt/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope: "global", mode: "append", content: "Be useful.\n", baseHash: promptJson.hash }),
    });
    assert.equal(savePromptRes.status, 200);
    assert.equal(fs.readFileSync(path.join(agentDir, "APPEND_SYSTEM.md"), "utf8"), "Be useful.\n");


    const invalidTokenSaveRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: `http://127.0.0.1:${mockPort}/v1`, apiKey: "test-key", model: "mock-a", name: "localmock", maxTokens: 0 }),
    });
    assert.equal(invalidTokenSaveRes.status, 400);
    assert.match((await invalidTokenSaveRes.json()).error, /Max output tokens must be a positive number/);

    const blankSaveRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: `http://127.0.0.1:${mockPort}/v1`, apiKey: "", model: "mock-a", name: "localmock" }),
    });
    assert.equal(blankSaveRes.status, 400);
    assert.match((await blankSaveRes.json()).error, /API Key is required/);

    const blankModelsRes = await webFetch(`${base}/api/models?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: `http://127.0.0.1:${mockPort}/v1`, apiKey: "" }),
    });
    assert.equal(blankModelsRes.status, 400);
    assert.match((await blankModelsRes.json()).error, /API Key is required/);

    const settingsRes = await webFetch(`${base}/api/settings?token=${token}`);
    assert.equal(settingsRes.status, 200);
    const settingsPreviewJson = await settingsRes.json();
    assert.equal(settingsPreviewJson.exists, true);
    assert.equal(settingsPreviewJson.parseError, null);
    assert.equal(settingsPreviewJson.json.defaultProvider, "localmock");
    assert.equal(settingsPreviewJson.json.defaultModel, "mock-a");
    assert.equal(settingsPreviewJson.json.defaultThinkingLevel, "high");
    assert.ok(settingsPreviewJson.content.includes("\"defaultProvider\": \"localmock\""));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web saves multiple models with a default marker", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-multi-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  const mock = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "mock-a" }, { id: "mock-b" }] }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => mock.listen(0, "127.0.0.1", resolve));
  const mockPort = mock.address().port;

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;

    const saveRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: `http://127.0.0.1:${mockPort}/v1`,
        apiKey: "test-key",
        name: "multimock",
        models: [
          { id: "mock-a", default: false },
          { id: "mock-b", default: true },
        ],
        defaultModel: "mock-b",
        maxTokens: 32000,
        reasoningEffort: "medium",
      }),
    });
    assert.equal(saveRes.status, 200);

    const modelsJson = JSON.parse(fs.readFileSync(path.join(agentDir, "models.json"), "utf8"));
    const saved = modelsJson.providers.multimock.models;
    assert.equal(saved.length, 2);
    assert.equal(saved[0].id, "mock-a");
    assert.equal(saved[0].default, undefined);
    assert.equal(saved[1].id, "mock-b");
    assert.equal(saved[1].default, true);

    const settingsJson = JSON.parse(fs.readFileSync(path.join(agentDir, "settings.json"), "utf8"));
    assert.equal(settingsJson.defaultProvider, "multimock");
    assert.equal(settingsJson.defaultModel, "mock-b");

    const configRes = await webFetch(`${base}/api/config?token=${token}`);
    assert.equal(configRes.status, 200);
    const configJson = await configRes.json();
    assert.equal(configJson.defaultModel, "mock-b");
    assert.deepEqual(configJson.providers[0].models, ["mock-a", "mock-b"]);
    assert.deepEqual(configJson.providers[0].modelConfigs.map((m) => m.id), ["mock-a", "mock-b"]);
    assert.deepEqual(configJson.providers[0].modelConfigs.map((m) => m.default), [false, true]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web edit preserves each model's on-disk contextWindow", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-keepctx-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  const mock = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "mock-a" }, { id: "mock-b" }] }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => mock.listen(0, "127.0.0.1", resolve));
  const mockPort = mock.address().port;

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    const modelsFile = path.join(agentDir, "models.json");

    const createRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: `http://127.0.0.1:${mockPort}/v1`,
        apiKey: "test-key",
        name: "keepctx",
        models: [{ id: "mock-a" }, { id: "mock-b", default: true }],
        maxTokens: 32000,
        reasoningEffort: "high",
      }),
    });
    assert.equal(createRes.status, 200);
    // brand-new provider: models fall back to the built-in default window
    let modelsJson = JSON.parse(fs.readFileSync(modelsFile, "utf8"));
    assert.equal(modelsJson.providers.keepctx.models[0].contextWindow, 128000);

    // simulate a contextWindow edited on disk after creation
    modelsJson.providers.keepctx.models[1].contextWindow = 999000;
    modelsJson.providers.keepctx.models[1].input = ["text", "image"];
    fs.writeFileSync(modelsFile, JSON.stringify(modelsJson, null, 2), "utf8");

    // re-saving the same provider (the payload carries no contextWindow) must not reset it
    const editRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: `http://127.0.0.1:${mockPort}/v1`,
        apiKey: "test-key",
        name: "keepctx",
        originalName: "keepctx",
        models: [{ id: "mock-a" }, { id: "mock-b", default: true }],
        maxTokens: 32000,
        reasoningEffort: "high",
      }),
    });
    assert.equal(editRes.status, 200);
    modelsJson = JSON.parse(fs.readFileSync(modelsFile, "utf8"));
    const saved = modelsJson.providers.keepctx.models;
    assert.equal(saved.find((m) => m.id === "mock-a").contextWindow, 128000);
    assert.equal(saved.find((m) => m.id === "mock-b").contextWindow, 999000);
    assert.deepEqual(saved.find((m) => m.id === "mock-b").input, ["text", "image"]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web rejects oversized request bodies and invalid base URLs", async () => {
  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;

    const oversized = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: `{"pad":"${"x".repeat(5 * 1024 * 1024)}"}`,
    });
    assert.equal(oversized.status, 400);
    assert.match((await oversized.json()).error, /Request body too large/);

    const badUrl = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "not a url", apiKey: "k", model: "m" }),
    });
    assert.equal(badUrl.status, 400);
    assert.match((await badUrl.json()).error, /Invalid base URL/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("provider web browser auto-open can be disabled for non-interactive runs", async () => {
  const { openBrowser } = await import("../src/provider-web.js");
  assert.equal(openBrowser("http://127.0.0.1:1", { env: { AXUM_PROVIDER_WEB_NO_OPEN: "1" } }), false);
});

test("provider web deletes a provider and switches the default", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-manage-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  const mock = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "mock-a" }] }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => mock.listen(0, "127.0.0.1", resolve));
  const mockPort = mock.address().port;

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    const baseUrl = `http://127.0.0.1:${mockPort}/v1`;

    const saveA = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl, apiKey: "test-key", name: "alpha", model: "mock-a", reasoningEffort: "high" }),
    });
    assert.equal(saveA.status, 200);
    const saveB = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl, apiKey: "test-key", name: "beta", model: "mock-a", reasoningEffort: "medium" }),
    });
    assert.equal(saveB.status, 200);

    const defaultRes = await webFetch(`${base}/api/providers/default?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "alpha", model: "mock-a", thinkingLevel: "low" }),
    });
    assert.equal(defaultRes.status, 200);
    let settingsJson = JSON.parse(fs.readFileSync(path.join(agentDir, "settings.json"), "utf8"));
    assert.equal(settingsJson.defaultProvider, "alpha");
    assert.equal(settingsJson.defaultThinkingLevel, "low");

    const deleteRes = await webFetch(`${base}/api/providers/delete?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "alpha" }),
    });
    assert.equal(deleteRes.status, 200);
    assert.equal((await deleteRes.json()).deleted, true);

    const modelsJson = JSON.parse(fs.readFileSync(path.join(agentDir, "models.json"), "utf8"));
    assert.equal(modelsJson.providers.alpha, undefined);
    assert.ok(modelsJson.providers.beta);
    settingsJson = JSON.parse(fs.readFileSync(path.join(agentDir, "settings.json"), "utf8"));
    assert.equal(settingsJson.defaultProvider, undefined);

    const missingRes = await webFetch(`${base}/api/providers/delete?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "ghost" }),
    });
    assert.equal(missingRes.status, 200);
    assert.equal((await missingRes.json()).deleted, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web exposes new-provider entry and keeps both providers after a second save", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-new-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  const mock = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "mock-a" }] }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => mock.listen(0, "127.0.0.1", resolve));
  const mockPort = mock.address().port;

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;

    const pageRes = await webFetch(`${base}/?token=${token}`);
    assert.equal(pageRes.status, 200);
    const pageHtml = await pageRes.text();
    assert.ok(pageHtml.includes('id="newProvider"'));
    assert.ok(pageHtml.includes('data-i18n="provNew"'));
    assert.ok(pageHtml.includes("newProviderForm"));
    assert.ok(pageHtml.includes("refreshProvidersList"));
    assert.ok(pageHtml.includes('id="preset-anthropic"'));
    assert.ok(pageHtml.includes('id="preset-openai-chat"'));
    assert.ok(pageHtml.includes('data-i18n="presetAnthropic"'));
    assert.ok(pageHtml.includes('data-i18n="presetOpenAIChat"'));
    assert.ok(pageHtml.includes("applyPreset"));
    assert.ok(pageHtml.includes('"baseUrl":"https://api.anthropic.com"'));
    assert.ok(pageHtml.includes('id="apiShape"'));
    assert.ok(pageHtml.includes('value="anthropic-messages"'));
    assert.ok(pageHtml.includes('data-i18n="apiShapeLabel"'));
    assert.ok(pageHtml.includes('"apiShapeNoFetch":"This API form has no model list endpoint'));
    assert.ok(pageHtml.includes("https://api.openai.com/v1"));

    const saveBody = {
      baseUrl: `http://127.0.0.1:${mockPort}/v1`,
      apiKey: "test-key",
      name: "firstmock",
      models: [{ id: "mock-a", default: true }],
      defaultModel: "mock-a",
      maxTokens: 32000,
      reasoningEffort: "high",
    };
    const firstRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(saveBody),
    });
    assert.equal(firstRes.status, 200);

    const secondRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...saveBody, name: "secondmock" }),
    });
    assert.equal(secondRes.status, 200);

    const modelsJson = JSON.parse(fs.readFileSync(path.join(agentDir, "models.json"), "utf8"));
    assert.ok(modelsJson.providers.firstmock);
    assert.ok(modelsJson.providers.secondmock);
    assert.deepEqual(modelsJson.providers.secondmock.models.map((m) => m.id), ["mock-a"]);

    const configRes = await webFetch(`${base}/api/config?token=${token}`);
    assert.equal(configRes.status, 200);
    const configJson = await configRes.json();
    assert.equal(configJson.providers.length, 2);
    assert.equal(configJson.defaultProvider, "firstmock");
    const editRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...saveBody, name: "secondmock", originalName: "secondmock", apiKey: "updated-key" }),
    });
    assert.equal(editRes.status, 200);
    const edited = await (await webFetch(`${base}/api/config?token=${token}`)).json();
    assert.equal(edited.providers.find((provider) => provider.id === "secondmock").apiKey, "updated-key");
    assert.equal(edited.defaultProvider, "firstmock");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web session read endpoint paginates and exposes structured tool parts", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-sessions-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const sessDir = path.join(agentDir, "sessions", "proj");
  fs.mkdirSync(sessDir, { recursive: true });
  const lines = [
    JSON.stringify({ type: "session", id: "s1", timestamp: "2024-01-02T03:04:05Z", cwd: "/work/proj", version: 2 }),
    JSON.stringify({ type: "message", id: "m1", message: { role: "assistant", content: [{ type: "tool_use", name: "bash", input: { command: "pwd" } }] } }),
    JSON.stringify({ type: "message", id: "m2", message: { role: "user", content: [{ type: "tool_result", content: "out" }] } }),
  ];
  fs.writeFileSync(path.join(sessDir, "a.jsonl"), lines.join("\n") + "\n");

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;

    const listRes = await webFetch(`${base}/api/sessions?token=${token}`);
    assert.equal(listRes.status, 200);
    assert.equal((await listRes.json()).projects[0].sessions[0].id, "s1");

    const fullRes = await webFetch(`${base}/api/sessions/read?token=${token}&file=${encodeURIComponent("proj/a.jsonl")}`);
    assert.equal(fullRes.status, 200);
    const fullJson = await fullRes.json();
    assert.equal(fullJson.total, 2);
    assert.equal(fullJson.messages[0].toolUse, "bash");

    const pagedRes = await webFetch(`${base}/api/sessions/read?token=${token}&file=${encodeURIComponent("proj/a.jsonl")}&skip=1`);
    assert.equal(pagedRes.status, 200);
    const pagedJson = await pagedRes.json();
    assert.equal(pagedJson.skip, 1);
    assert.equal(pagedJson.total, 2);
    assert.equal(pagedJson.messages[0].toolResult, true);
    assert.equal(pagedJson.messages[0].text, "out");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web page emits a parseable inline script", async () => {
  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    const res = await webFetch(`${base}/?token=${token}`);
    assert.equal(res.status, 200);
    const html = await res.text();
    const match = /<script>([\s\S]*?)<\/script>/.exec(html);
    assert.ok(match, "page must embed an inline script");
    // Compiling (not executing) the emitted script catches template-literal
    // escape leaks that turn into real newlines inside string literals.
    assert.doesNotThrow(() => new Function(match[1]), "inline script must parse");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("provider web save renames the provider instead of cloning", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-rename-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const modelsFile = path.join(agentDir, "models.json");
  const mk = (name) => ({
    baseUrl: "https://api.example.com/v1",
    apiKey: "test-key",
    models: [{ id: "m-1", default: true }],
    name,
  });
  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    const save = async (body) => {
      const res = await webFetch(`${base}/api/save?token=${token}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const text = await res.text(); // drain so keep-alive sockets close
      return { status: res.status, body: text };
    };

    assert.equal((await save(mk("alpha"))).status, 200);
    const renamed = await save({ ...mk("beta"), originalName: "alpha" });
    assert.equal(renamed.status, 200);
    assert.equal(JSON.parse(renamed.body).provider, "beta");
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(modelsFile, "utf8")).providers), ["beta"]);

    // renaming onto an unrelated existing provider must not silently overwrite
    await save(mk("gamma"));
    const conflict = await save({ ...mk("beta"), originalName: "gamma" });
    assert.equal(conflict.status, 400);
    assert.match(conflict.body, /already exists/);
    const settings = JSON.parse(fs.readFileSync(path.join(agentDir, "settings.json"), "utf8"));
    assert.deepEqual(settings, { defaultProvider: "beta", defaultModel: "m-1", defaultThinkingLevel: "high" });
    const modelsAfter = JSON.parse(fs.readFileSync(modelsFile, "utf8"));
    assert.deepEqual(Object.keys(modelsAfter.providers).sort(), ["beta", "gamma"]);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    delete process.env.PI_CODING_AGENT_DIR;
    if (previous !== undefined) process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web save refuses to clobber an existing provider on creation", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-dup-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const modelsFile = path.join(agentDir, "models.json");
  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    const save = async (body) => {
      const res = await webFetch(`${base}/api/save?token=${token}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, body: text };
    };
    const mk = (apiKey, model) => ({
      baseUrl: "https://api.example.com/v1",
      apiKey,
      models: [{ id: model, default: true }],
      name: "alpha",
    });

    assert.equal((await save(mk("key-1", "m-1"))).status, 200);
    const dup = await save(mk("key-2", "m-2"));
    assert.equal(dup.status, 400);
    assert.match(dup.body, /already exists/);

    const models = JSON.parse(fs.readFileSync(modelsFile, "utf8"));
    assert.deepEqual(Object.keys(models.providers), ["alpha"]);
    assert.equal(models.providers.alpha.apiKey, "key-1", "existing provider must not be clobbered");
    assert.equal(models.providers.alpha.models[0].id, "m-1");
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    delete process.env.PI_CODING_AGENT_DIR;
    if (previous !== undefined) process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web saves the selected API form and refuses model listing for native forms", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-api-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;

    const saveRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api: "anthropic-messages",
        baseUrl: "https://api.anthropic.com",
        apiKey: "test-key",
        name: "anthropic-native",
        models: [{ id: "claude-sonnet-5", default: true }],
        defaultModel: "claude-sonnet-5",
        maxTokens: 128000,
        reasoningEffort: "high",
      }),
    });
    assert.equal(saveRes.status, 200);

    const modelsJson = JSON.parse(fs.readFileSync(path.join(agentDir, "models.json"), "utf8"));
    assert.equal(modelsJson.providers["anthropic-native"].api, "anthropic-messages");
    assert.ok(!("compat" in modelsJson.providers["anthropic-native"]), "native form defers compat to pi-ai");

    const configRes = await webFetch(`${base}/api/config?token=${token}`);
    const configJson = await configRes.json();
    assert.equal(configJson.providers[0].api, "anthropic-messages");

    const listRes = await webFetch(`${base}/api/models?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ api: "anthropic-messages", baseUrl: "https://api.anthropic.com", apiKey: "test-key" }),
    });
    assert.equal(listRes.status, 400);
    assert.match((await listRes.json()).error, /OpenAI-compatible and Responses API forms/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web export/import round-trip migrates providers and the default selection", async () => {
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-export-src-"));
  const dstDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-export-dst-"));
  const previous = process.env.PI_CODING_AGENT_DIR;

  process.env.PI_CODING_AGENT_DIR = srcDir;
  const srcServer = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(srcServer.url);
    const base = `http://127.0.0.1:${srcServer.server.address().port}`;
    const saveRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api: "anthropic-messages",
        baseUrl: "https://api.anthropic.com",
        apiKey: "test-key",
        name: "anthropic-native",
        models: [{ id: "claude-sonnet-5", default: true }],
        reasoningEffort: "high",
      }),
    });
    assert.equal(saveRes.status, 200);
    const defaultRes = await webFetch(`${base}/api/providers/default?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "anthropic-native", model: "claude-sonnet-5", thinkingLevel: "high" }),
    });
    assert.equal(defaultRes.status, 200);

    const exportRes = await webFetch(`${base}/api/providers/export?token=${token}`);
    assert.equal(exportRes.status, 200);
    const exported = await exportRes.json();
    assert.equal(exported.providers["anthropic-native"].api, "anthropic-messages");
    assert.equal(exported.defaultProvider, "anthropic-native");
    assert.equal(exported.defaultModel, "claude-sonnet-5");

    // import into a fresh target agent dir via its own server instance
    process.env.PI_CODING_AGENT_DIR = dstDir;
    const dstServer = await startProviderWeb({ openBrowser: false });
    try {
      const dstToken = await readWebToken(dstServer.url);
      const dstBase = `http://127.0.0.1:${dstServer.server.address().port}`;
      const importRes = await webFetch(`${dstBase}/api/providers/import?token=${dstToken}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ config: exported, overwrite: true }),
      });
      assert.equal(importRes.status, 200);
      const importJson = await importRes.json();
      assert.equal(importJson.added, 1);
      assert.equal(importJson.defaultRestored, true);

      const dstModels = JSON.parse(fs.readFileSync(path.join(dstDir, "models.json"), "utf8"));
      assert.deepEqual(Object.keys(dstModels.providers), ["anthropic-native"]);
      assert.equal(dstModels.providers["anthropic-native"].apiKey, "test-key");
      const dstSettings = JSON.parse(fs.readFileSync(path.join(dstDir, "settings.json"), "utf8"));
      assert.equal(dstSettings.defaultProvider, "anthropic-native");
      assert.equal(dstSettings.defaultModel, "claude-sonnet-5");
      assert.equal(dstSettings.defaultThinkingLevel, "high");
    } finally {
      await new Promise((resolve) => dstServer.server.close(resolve));
    }
  } finally {
    await new Promise((resolve) => srcServer.server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web clones a provider under a fresh name without touching the source", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-clone-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const modelsFile = path.join(agentDir, "models.json");

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;

    const saveRes = await webFetch(`${base}/api/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api: "anthropic-messages",
        baseUrl: "https://api.anthropic.com",
        apiKey: "test-key",
        name: "alpha",
        models: [{ id: "claude-sonnet-5", default: true }],
        maxTokens: 128000,
        reasoningEffort: "high",
      }),
    });
    assert.equal(saveRes.status, 200);

    // simulate a contextWindow edited on disk after creation, then verify the clone keeps it
    const tuned = JSON.parse(fs.readFileSync(modelsFile, "utf8"));
    tuned.providers.alpha.models[0].contextWindow = 1000000;
    fs.writeFileSync(modelsFile, JSON.stringify(tuned, null, 2), "utf8");

    const pageRes = await webFetch(`${base}/?token=${token}`);
    const pageHtml = await pageRes.text();
    assert.ok(pageHtml.includes("\"provClone\":\"Clone\""), "page must ship the clone button label");
    assert.ok(pageHtml.includes("cloneProviderAction"), "page must ship the clone handler");
    assert.ok(pageHtml.includes("/api/providers/clone"), "page must call the clone endpoint");

    const cloneRes = await webFetch(`${base}/api/providers/clone?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "alpha" }),
    });
    assert.equal(cloneRes.status, 200);
    const cloneJson = await cloneRes.json();
    assert.equal(cloneJson.source, "alpha");
    assert.equal(cloneJson.name, "alpha-copy");
    assert.equal(cloneJson.provider.api, "anthropic-messages");
    assert.equal(cloneJson.provider.apiKey, "test-key");
    assert.equal(cloneJson.provider.models[0].id, "claude-sonnet-5");

    const models = JSON.parse(fs.readFileSync(modelsFile, "utf8"));
    assert.deepEqual(Object.keys(models.providers), ["alpha", "alpha-copy"]);
    assert.equal(models.providers.alpha.apiKey, "test-key");
    assert.equal(models.providers["alpha-copy"].models[0].contextWindow, 1000000);

    // the default pointer must stay on the source provider
    const settings = JSON.parse(fs.readFileSync(path.join(agentDir, "settings.json"), "utf8"));
    assert.equal(settings.defaultProvider, "alpha");

    const missingRes = await webFetch(`${base}/api/providers/clone?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "ghost" }),
    });
    assert.equal(missingRes.status, 400);
    assert.match((await missingRes.json()).error, /does not exist/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web batch-deletes sessions and round-trips them through provider export/import", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-batch-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  fs.mkdirSync(path.join(agentDir, "sessions", "proj"), { recursive: true });
  fs.mkdirSync(path.join(agentDir, "sessions", "other"), { recursive: true });
  const bodyA = JSON.stringify({ type: "session", id: "s1", timestamp: "2024-01-02T03:04:05Z", cwd: "/p", version: 2 }) + "\n"
    + JSON.stringify({ type: "message", id: "m1", message: { role: "user", content: "batch delete me" } }) + "\n";
  const bodyB = JSON.stringify({ type: "session", id: "s2", timestamp: "2024-01-03T03:04:05Z", cwd: "/p", version: 2 }) + "\n"
    + JSON.stringify({ type: "message", id: "m2", message: { role: "user", content: "keep and export me" } }) + "\n";
  const bodyC = bodyA.replace("s1", "s3").replace("m1", "m3");
  fs.writeFileSync(path.join(agentDir, "sessions", "proj", "a.jsonl"), bodyA);
  fs.writeFileSync(path.join(agentDir, "sessions", "proj", "b.jsonl"), bodyB);
  fs.writeFileSync(path.join(agentDir, "sessions", "other", "c.jsonl"), bodyC);

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;

    const batchRes = await webFetch(`${base}/api/sessions/delete-batch?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ files: ["proj/a.jsonl", "other/c.jsonl", "proj/missing.jsonl"] }),
    });
    assert.equal(batchRes.status, 200);
    const batch = await batchRes.json();
    assert.equal(batch.deleted, 2);
    assert.equal(batch.total, 3);
    assert.deepEqual(batch.failed, [{ file: "proj/missing.jsonl", reason: "not found" }]);
    assert.equal(fs.existsSync(path.join(agentDir, "sessions", "proj", "a.jsonl")), false);
    assert.equal(fs.existsSync(path.join(agentDir, "sessions", "other", "c.jsonl")), false);
    assert.equal(fs.existsSync(path.join(agentDir, "sessions", "other")), false);
    assert.equal(fs.existsSync(path.join(agentDir, "sessions", "proj", "b.jsonl")), true);

    const exportRes = await webFetch(`${base}/api/providers/export?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ files: ["proj/b.jsonl"] }),
    });
    assert.equal(exportRes.status, 200);
    const exported = await exportRes.json();
    assert.ok(exported.providers, "export still carries providers");
    assert.equal(exported.sessions.length, 1);
    assert.equal(exported.sessions[0].file, "proj/b.jsonl");
    assert.equal(exported.sessions[0].content, bodyB);

    const dstDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-batch-dst-"));
    process.env.PI_CODING_AGENT_DIR = dstDir;
    const importRes = await webFetch(`${base}/api/providers/import?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: exported, overwrite: true }),
    });
    assert.equal(importRes.status, 200);
    const imported = await importRes.json();
    assert.ok(imported.sessions, "import result must report session restore");
    assert.equal(imported.sessions.added, 1);
    assert.equal(imported.sessions.failed.length, 0);
    assert.equal(fs.readFileSync(path.join(dstDir, "sessions", "proj", "b.jsonl"), "utf8"), bodyB);
    fs.rmSync(dstDir, { recursive: true, force: true });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web batch delete rejects an empty file list", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-batch-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    const res = await webFetch(`${base}/api/sessions/delete-batch?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ files: [] }),
    });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /files must be a non-empty array/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web lists, deletes and round-trips prompt history through export/import", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-history-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  fs.mkdirSync(path.join(agentDir, "sessions", "--test-proj--"), { recursive: true });
  fs.mkdirSync(path.join(agentDir, "sessions", "--other-proj--"), { recursive: true });
  fs.writeFileSync(
    path.join(agentDir, "sessions", "--test-proj--", "prompt-history"),
    JSON.stringify("keep me") + "\n" + JSON.stringify("delete me") + "\n" + JSON.stringify("delete me") + "\n",
  );
  fs.writeFileSync(
    path.join(agentDir, "sessions", "--other-proj--", "prompt-history"),
    JSON.stringify("other prompt") + "\n",
  );

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;

    const listRes = await webFetch(`${base}/api/prompt-history?token=${token}`);
    assert.equal(listRes.status, 200);
    const listed = await listRes.json();
    assert.equal(listed.totalEntries, 3);
    const proj = listed.projects.find((p) => p.dir === "--test-proj--");
    assert.ok(proj, "test-proj must be listed");
    // duplicates collapse: 3 raw lines -> 2 entries + 1 duplicate
    assert.equal(proj.entries.length, 2);
    assert.equal(proj.duplicates, 1);
    assert.equal(proj.entries[0].text, "delete me");
    assert.equal(proj.entries[1].text, "keep me");
    const delIdx = proj.entries[0].index;

    const batchRes = await webFetch(`${base}/api/prompt-history/delete-batch?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: "--test-proj--", indexes: [delIdx, 99] }),
    });
    assert.equal(batchRes.status, 200);
    const batch = await batchRes.json();
    assert.equal(batch.deleted, 1);
    assert.equal(batch.failed.length, 1);
    assert.match(batch.failed[0].reason, /out of range|invalid|not found/i);

    const afterList = await (await webFetch(`${base}/api/prompt-history?token=${token}`)).json();
    const afterProj = afterList.projects.find((p) => p.dir === "--test-proj--");
    assert.equal(afterProj.entries.length, 1);
    assert.equal(afterProj.entries[0].text, "keep me");

    // export must carry prompt history alongside providers/sessions
    const exportRes = await webFetch(`${base}/api/providers/export?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(exportRes.status, 200);
    const exported = await exportRes.json();
    assert.ok(Array.isArray(exported.promptHistory), "export must carry promptHistory");
    assert.equal(exported.promptHistory.length, 2);
    const exportedProj = exported.promptHistory.find((p) => p.project === "--test-proj--");
    assert.deepEqual(exportedProj.entries, ["keep me"]);

    // import into a fresh agent dir restores history
    const dstDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-history-dst-"));
    process.env.PI_CODING_AGENT_DIR = dstDir;
    const importRes = await webFetch(`${base}/api/providers/import?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: exported, overwrite: true }),
    });
    assert.equal(importRes.status, 200);
    const imported = await importRes.json();
    assert.ok(imported.promptHistory, "import result must report prompt history restore");
    assert.equal(imported.promptHistory.added, 2);
    assert.equal(imported.promptHistory.failed.length, 0);
    const restored = fs.readFileSync(path.join(dstDir, "sessions", "--test-proj--", "prompt-history"), "utf8");
    assert.deepEqual(restored.trim().split("\n").map((l) => JSON.parse(l)), ["keep me"]);

    // delete-all clears every project
    const delAllRes = await webFetch(`${base}/api/prompt-history/delete-all?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    assert.equal(delAllRes.status, 200);
    const delAll = await delAllRes.json();
    assert.equal(delAll.deleted, 2);
    assert.equal(fs.existsSync(path.join(dstDir, "sessions", "--test-proj--", "prompt-history")), false);
    fs.rmSync(dstDir, { recursive: true, force: true });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web prompt history delete rejects traversal and missing project", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-history-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const project of ["../evil", "a/b", ".."]) {
      const res = await webFetch(`${base}/api/prompt-history/delete?token=${token}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project, index: 0 }),
      });
      assert.equal(res.status, 400);
      assert.match((await res.json()).error, /Invalid project/);
    }
    const noProject = await webFetch(`${base}/api/prompt-history/delete?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ index: 0 }),
    });
    assert.equal(noProject.status, 400);
    const emptyBatch = await webFetch(`${base}/api/prompt-history/delete-batch?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: "--p--", indexes: [] }),
    });
    assert.equal(emptyBatch.status, 400);
    assert.match((await emptyBatch.json()).error, /indexes must be a non-empty array/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});

test("provider web promotes one prompt to global history and removes global entries individually", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-global-history-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const projectDir = path.join(agentDir, "sessions", "--global-test--");
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, "prompt-history"), JSON.stringify("project prompt") + "\n" + JSON.stringify("shared prompt") + "\n");
  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const html = await (await webFetch(base)).text();
    const token = JSON.parse(html.match(/const token=("(?:[^"\\]|\\.)*")/)[1]);
    const auth = { "x-axum-token": token };
    const before = await (await webFetch(`${base}/api/prompt-history?token=${token}`, { headers: auth })).json();
    const project = before.projects.find((entry) => entry.dir === "--global-test--");
    const shared = project.entries.find((entry) => entry.text === "shared prompt");
    const promoteRes = await webFetch(`${base}/api/prompt-history/global/promote?token=${token}`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ project: "--global-test--", index: shared.index }),
    });
    assert.equal(promoteRes.status, 200);
    const promoted = await (await webFetch(`${base}/api/prompt-history?token=${token}`, { headers: auth })).json();
    const global = promoted.projects.find((entry) => entry.scope === "global");
    assert.equal(global.entries[0].text, "shared prompt");
    assert.equal(promoted.projects.find((entry) => entry.dir === "--global-test--").entries.length, 1);
    const deleteAllRes = await webFetch(`${base}/api/prompt-history/delete-all?token=${token}`, { method: "POST", headers: auth });
    assert.equal(deleteAllRes.status, 200);
    const afterDeleteAll = await (await webFetch(`${base}/api/prompt-history?token=${token}`, { headers: auth })).json();
    assert.equal(afterDeleteAll.projects.find((entry) => entry.scope === "global").entries.length, 1);
    const globalIndex = afterDeleteAll.projects.find((entry) => entry.scope === "global").entries[0].index;
    const deleteGlobalRes = await webFetch(`${base}/api/prompt-history/global/delete?token=${token}`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ index: globalIndex }),
    });
    assert.equal(deleteGlobalRes.status, 200);
    assert.equal((await deleteGlobalRes.json()).deleted, 1);
    const afterGlobalDelete = await (await webFetch(`${base}/api/prompt-history?token=${token}`, { headers: auth })).json();
    assert.equal(afterGlobalDelete.totalEntries, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    fs.rmSync(agentDir, { recursive: true, force: true });
  }
});

test("provider web manages the /plan template through the system-prompt API", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "axum-plan-web-"));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    const planPath = path.join(home, ".pi", "agent", "plan-prompt.md");

    const readRes = await webFetch(`${base}/api/system-prompt?token=${token}&scope=project&mode=plan`);
    assert.equal(readRes.status, 200);
    const readJson = await readRes.json();
    assert.equal(readJson.path, planPath);
    assert.equal(readJson.scope, "global");
    assert.equal(readJson.exists, false);

    const badSaveRes = await webFetch(`${base}/api/system-prompt/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "plan", content: "no placeholder here" }),
    });
    assert.equal(badSaveRes.status, 400);
    assert.match((await badSaveRes.json()).error, /must include \{\{requirement\}\}/);

    const saveRes = await webFetch(`${base}/api/system-prompt/save?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "plan", content: "Plan it: {{requirement}} with care.\n", baseHash: readJson.hash }),
    });
    assert.equal(saveRes.status, 200);
    assert.equal(fs.readFileSync(planPath, "utf8"), "Plan it: {{requirement}} with care.\n");

    const afterSave = await (await webFetch(`${base}/api/system-prompt?token=${token}&mode=plan`)).json();
    assert.equal(afterSave.exists, true);
    assert.notEqual(afterSave.hash, readJson.hash);

    const badDeleteRes = await webFetch(`${base}/api/system-prompt/delete?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "append" }),
    });
    assert.equal(badDeleteRes.status, 400);
    assert.match((await badDeleteRes.json()).error, /\/plan template/);

    const deleteRes = await webFetch(`${base}/api/system-prompt/delete?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "plan" }),
    });
    assert.equal(deleteRes.status, 200);
    const deleteJson = await deleteRes.json();
    assert.equal(deleteJson.deleted, true);
    assert.equal(deleteJson.exists, false);
    assert.equal(fs.existsSync(planPath), false);

    const deleteAgainRes = await webFetch(`${base}/api/system-prompt/delete?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "plan" }),
    });
    assert.equal(deleteAgainRes.status, 200);
    assert.equal((await deleteAgainRes.json()).deleted, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("model availability testing sends real chat completions with capped concurrency", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-agent-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  const seenPaths = [];
  let inFlight = 0;
  let peakInFlight = 0;
  const mock = http.createServer((req, res) => {
    seenPaths.push(`${req.method} ${req.url}`);
    if (req.method !== "POST" || !req.url.startsWith("/v1/chat/completions")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
      return;
    }
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      setTimeout(() => {
        inFlight -= 1;
        const model = JSON.parse(body).model;
        if (model.startsWith("real-ok")) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "pong" } }] }));
        } else if (model === "fake-body") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: "model unavailable" } }));
        } else {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "not found" }));
        }
      }, 150);
    });
  });
  await new Promise((resolve) => mock.listen(0, "127.0.0.1", resolve));
  const mockPort = mock.address().port;

  const { server, url } = await startProviderWeb({ openBrowser: false });
  try {
    const token = await readWebToken(url);
    const base = `http://127.0.0.1:${server.address().port}`;
    const testRes = await webFetch(`${base}/api/models/test?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: `http://127.0.0.1:${mockPort}/v1`,
        apiKey: "test-key",
        models: ["real-ok", "fake-body", "missing-model", "real-ok-2", "real-ok-3"],
      }),
    });
    assert.equal(testRes.status, 200);
    const { results } = await testRes.json();
    const byModel = new Map(results.map((r) => [r.model, r]));
    assert.equal(byModel.get("real-ok").ok, true);
    assert.equal(byModel.get("real-ok-2").ok, true);
    assert.equal(byModel.get("real-ok-3").ok, true);
    assert.equal(byModel.get("fake-body").ok, false);
    assert.equal(byModel.get("fake-body").detail, "response missing choices array");
    assert.equal(byModel.get("missing-model").ok, false);
    assert.equal(byModel.get("missing-model").detail, "HTTP 404");
    assert.ok(seenPaths.every((entry) => entry.startsWith("POST /v1/chat/completions")), "must probe every model with a real completion, no GET shortcut");
    assert.equal(seenPaths.length, 5);
    assert.ok(peakInFlight > 1, "mock should observe overlapping requests");
    assert.ok(peakInFlight <= 3, `expected peak in-flight <= 3, got ${peakInFlight}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});
