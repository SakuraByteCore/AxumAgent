import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { modelContextFromMetadata } from "./provider-model-context.js";

export function getAgentDir(env = process.env) {
  if (env.PI_CODING_AGENT_DIR) return expandTilde(env.PI_CODING_AGENT_DIR);
  return path.join(os.homedir(), ".pi", "agent");
}

export function getModelsPath(env = process.env) {
  return path.join(getAgentDir(env), "models.json");
}

export function getAxumConfigPath(env = process.env) {
  return path.join(getAgentDir(env), "axum.json");
}

export function getSettingsPath(env = process.env) {
  return path.join(getAgentDir(env), "settings.json");
}

function expandTilde(value) {
  if (value === "~") return os.homedir();
  if (value.startsWith("~/")) return path.join(os.homedir(), value.slice(2));
  return path.resolve(value);
}

function readJsonFile(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, "utf8").trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Failed to parse ${file}: ${error.message}`);
  }
}

function writeJsonFile(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch {}
}

export function loadModelsConfig(file = getModelsPath()) {
  const config = readJsonFile(file);
  if (config.providers === undefined) config.providers = {};
  if (typeof config.providers !== "object" || config.providers === null || Array.isArray(config.providers)) {
    throw new Error(`${file}: providers must be an object`);
  }
  return config;
}

export function saveModelsConfig(config, file = getModelsPath()) {
  writeJsonFile(file, config);
}

export function providerNameFromBaseUrl(baseUrl) {
  const url = new URL(baseUrl);
  return url.hostname.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "openai-compatible";
}

export function normalizeBaseUrl(baseUrl) {
  const trimmed = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) throw new Error("Base URL is required");
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`Invalid base URL: ${trimmed}`);
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error("Base URL must start with http:// or https://");
  return url.toString().replace(/\/+$/, "");
}

const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

export const DEFAULT_THINKING_LEVEL = "high";

/** Fallback context-window / max-output-token sizes applied when a model spec omits them.
 * Shared by the backend `buildModelConfig` default and the `axum web` new-provider form
 * initial values — single source of truth so both stay in sync. Provider presets keep
 * their own vendor-specific values (e.g. Anthropic's 1M window); these are only the
 * generic "nothing specified" fallbacks. */
export const DEFAULT_MODEL_CONTEXT_WINDOW = 128000;
export const DEFAULT_MODEL_MAX_TOKENS = 32000;

/** Reference templates for the `axum web` Provider tab: one click fills API form, baseUrl/name/token
 * defaults and model candidates. Models stay editable suggestions — the Fetch button and
 * `/models` remain the authoritative source, and no preset ever ships an API key. */
export const PROVIDER_PRESETS = [
  {
    id: "anthropic",
    labelKey: "presetAnthropic",
    api: "anthropic-messages",
    baseUrl: "https://api.anthropic.com",
    name: "anthropic",
    contextWindow: 1000000,
    maxTokens: 128000,
    reasoningEffort: "high",
    suggestedModels: ["claude-sonnet-5", "claude-opus-5"],
  },
  {
    id: "openai-chat",
    labelKey: "presetOpenAIChat",
    api: "openai-completions",
    baseUrl: "https://api.openai.com/v1",
    name: "openai",
    contextWindow: 128000,
    maxTokens: 16384,
    reasoningEffort: "off",
    suggestedModels: ["gpt-4o", "gpt-4.1"],
  },
  {
    id: "openai-responses",
    labelKey: "presetOpenAIResponses",
    api: "openai-responses",
    baseUrl: "https://api.openai.com/v1",
    name: "openai-responses",
    contextWindow: 128000,
    maxTokens: 16384,
    reasoningEffort: "off",
    suggestedModels: ["gpt-5", "gpt-4.1"],
  },
];

/** API forms selectable on the Provider tab. `fetchable` marks whether `/models` can list
 * models for this form — Anthropic's native Messages API exposes no list endpoint, so its
 * candidates come only from preset suggestions. */
export const API_FORMS = [
  { id: "openai-completions", labelKey: "apiShapeOpenAI", fetchable: true },
  { id: "openai-responses", labelKey: "apiShapeOpenAIResponses", fetchable: true },
  { id: "anthropic-messages", labelKey: "apiShapeAnthropic", fetchable: false },
];

export const DEFAULT_API_FORM = "openai-completions";

function positiveNumber(value, fallback, name) {
  if (value === undefined || value === null || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${name} must be a positive number`);
  return Math.floor(number);
}

export function normalizeThinkingLevel(value, fallback = "off") {
  const level = String(value ?? "").trim().toLowerCase();
  if (THINKING_LEVELS.includes(level)) return level;
  if (value === undefined || value === null || value === "") return fallback;
  throw new Error(`Unsupported reasoning strength: ${value}`);
}

/** The five-level map older Axum builds wrote for every reasoning model. */
const LEGACY_THINKING_LEVEL_MAP = {
  off: null,
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
};

function isLegacyThinkingLevelMap(map) {
  const keys = Object.keys(map);
  if (keys.length !== Object.keys(LEGACY_THINKING_LEVEL_MAP).length) return false;
  return keys.every((key) => key in LEGACY_THINKING_LEVEL_MAP && map[key] === LEGACY_THINKING_LEVEL_MAP[key]);
}

function thinkingLevelMap() {
  return {
    off: null,
    minimal: "minimal",
    low: "low",
    medium: "medium",
    high: "high",
    xhigh: "xhigh",
    max: "max",
  };
}

export function buildModelConfig(spec, providerReasoningEffort) {
  const id = String(spec.id ?? spec.model ?? "").trim();
  if (!id) throw new Error("Model is required");
  const reasoningEffort = normalizeThinkingLevel(spec.reasoningEffort ?? spec.thinkingLevel ?? providerReasoningEffort);
  const reasoningEnabled = reasoningEffort !== "off" || Boolean(spec.reasoning);
  const modelConfig = {
    id,
    name: String(spec.name || id),
    reasoning: reasoningEnabled,
    reasoningEffort,
    contextWindow: positiveNumber(spec.contextWindow, DEFAULT_MODEL_CONTEXT_WINDOW, "Context window"),
    maxTokens: positiveNumber(spec.maxTokens, DEFAULT_MODEL_MAX_TOKENS, "Max output tokens"),
  };
  if (reasoningEnabled) modelConfig.thinkingLevelMap = thinkingLevelMap();
  if (spec.input !== undefined) {
    if (!Array.isArray(spec.input) || !spec.input.length || spec.input.some((value) => value !== "text" && value !== "image")) {
      throw new Error("Model input must be a non-empty array of text/image");
    }
    modelConfig.input = [...new Set(spec.input)];
  }
  if (spec.default) modelConfig.default = true;
  return modelConfig;
}

export function buildModelConfigs(options, providerReasoningEffort) {
  if (Array.isArray(options.models) && options.models.length) {
    return options.models.map((spec) => buildModelConfig(spec || {}, providerReasoningEffort));
  }
  return [buildModelConfig({
    id: options.model,
    name: options.modelName,
    input: options.input,
    contextWindow: options.contextWindow,
    maxTokens: options.maxTokens,
    reasoning: options.reasoning,
  }, providerReasoningEffort)];
}

/** API form ids pass through verbatim: known ids drive the Provider UI, while unknown ids
 * (e.g. a hand-written value in models.json) must survive a re-save untouched — only an
 * empty value falls back to the default form. */
function normalizeApiForm(value) {
  const id = String(value || "").trim();
  if (!id) return DEFAULT_API_FORM;
  return id;
}

function providerTokenLimit(value) {
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit <= 0 || (typeof value !== "number" && typeof value !== "string")) {
    throw new Error("Max output tokens must be a positive integer");
  }
  return limit;
}

export function supportsProviderTransport(api) {
  return api === "openai-responses" || api === "openai-codex-responses";
}

export function readProviderTransport(model, file = getModelsPath()) {
  const { providers } = loadModelsConfig(file);
  const provider = Object.hasOwn(providers, model.provider) && providers[model.provider];
  if (!provider || provider.api !== model.api) return undefined;
  return provider.transport === "websocket" ? "websocket" : "sse";
}

export function buildProvider(options) {
  const api = normalizeApiForm(options.api);
  const providerReasoningEffort = normalizeThinkingLevel(options.reasoningEffort ?? options.thinkingLevel);
  const modelConfigs = buildModelConfigs(options, providerReasoningEffort);
  const provider = {
    baseUrl: normalizeBaseUrl(options.baseUrl),
    api,
    models: modelConfigs,
  };
  if (options.transport !== undefined && !["sse", "websocket"].includes(options.transport)) {
    throw new Error("Invalid provider transport");
  }
  if (options.transport === "websocket" && !supportsProviderTransport(api)) {
    throw new Error("WebSocket is only available for Responses providers");
  }
  if (options.transport === "websocket") provider.transport = options.transport;

  if (options.providerMaxTokens !== undefined) {
    provider.maxTokens = providerTokenLimit(options.providerMaxTokens);
    for (const model of modelConfigs) model.maxTokens = provider.maxTokens;
  }

  if (options.apiKeyEnv) provider.apiKey = `$${options.apiKeyEnv}`;
  else if (String(options.apiKey || "").trim()) provider.apiKey = String(options.apiKey).trim();
  else throw new Error("API Key is required");

  const reasoningEnabled = modelConfigs.some((model) => model.reasoning);
  const supportsReasoningEffort = options.supportsReasoningEffort ?? reasoningEnabled;
  if (api === "openai-completions" && (!options.supportsDeveloperRole || !supportsReasoningEffort)) {
    provider.compat = {};
    if (!options.supportsDeveloperRole) provider.compat.supportsDeveloperRole = false;
    if (!supportsReasoningEffort) provider.compat.supportsReasoningEffort = false;
  }

  return provider;
}

/** Kept for backward compatibility with earlier callers of this module. */
export const buildOpenAICompatibleProvider = buildProvider;

export function upsertProvider(options, file = getModelsPath()) {
  const provider = buildProvider(options);
  const name = options.name || providerNameFromBaseUrl(provider.baseUrl);
  const config = loadModelsConfig(file);
  const originalName = String(options.originalName || "").trim();
  const previousModels = config.providers[originalName || name]?.models ?? [];
  if (options.transport === undefined && supportsProviderTransport(provider.api)
      && config.providers[originalName || name]?.transport === "websocket") provider.transport = "websocket";
  const renaming = Boolean(originalName) && originalName !== name;
  if (renaming) {
    if (config.providers[name] !== undefined) throw new Error(`Provider "${name}" already exists`);
    delete config.providers[originalName];
  } else if (!originalName && config.providers[name] !== undefined) {
    // No originalName means creation, not update: refuse to clobber an existing provider.
    throw new Error(`Provider "${name}" already exists`);
  }
  for (const model of provider.models) {
    const previous = previousModels.find((item) => item.id === model.id);
    if (model.input === undefined && previous?.input !== undefined) model.input = [...previous.input];
  }
  config.providers[name] = provider;
  saveModelsConfig(config, file);
  let renamedDefault = false;
  if (renaming) {
    const settings = readJsonFile(getSettingsPath());
    if (settings.defaultProvider === originalName) {
      settings.defaultProvider = name;
      renamedDefault = true;
      writeJsonFile(getSettingsPath(), settings);
    }
  }
  return { file, name, provider: config.providers[name], renamed: renaming, renamedDefault };
}

/** Kept for backward compatibility with earlier callers of this module. */
export const upsertOpenAICompatibleProvider = upsertProvider;

function uniqueCloneName(providers, base) {
  let candidate = `${base}-copy`;
  let counter = 2;
  while (Object.prototype.hasOwnProperty.call(providers, candidate)) {
    candidate = `${base}-copy-${counter++}`;
  }
  return candidate;
}

/** Duplicates a provider record under a fresh name, leaving the source untouched. */
export function cloneProvider(name, file = getModelsPath()) {
  const trimmed = String(name || "").trim();
  if (!trimmed) throw new Error("Provider name is required");
  const config = loadModelsConfig(file);
  const source = config.providers[trimmed];
  if (!source) throw new Error(`Provider "${trimmed}" does not exist`);
  const cloneName = uniqueCloneName(config.providers, trimmed);
  config.providers[cloneName] = structuredClone(source);
  saveModelsConfig(config, file);
  return { file, name: cloneName, source: trimmed, provider: config.providers[cloneName] };
}

export function saveProviderMaxTokens(selection, file = getModelsPath()) {
  const name = String(selection.provider || "").trim();
  const maxTokens = providerTokenLimit(selection.maxTokens);
  const config = loadModelsConfig(file);
  if (!Object.hasOwn(config.providers, name)) throw new Error(`Provider "${name}" does not exist`);
  const provider = config.providers[name];
  provider.maxTokens = maxTokens;
  for (const model of provider.models || []) model.maxTokens = maxTokens;
  saveModelsConfig(config, file);
  return { provider: name, maxTokens, file };
}

export function deleteProvider(name, file = getModelsPath()) {
  const trimmed = String(name || "").trim();
  if (!trimmed) return { file, name: "", deleted: false };
  const config = loadModelsConfig(file);
  const existed = config.providers[trimmed] !== undefined;
  if (!existed) return { file, name: trimmed, deleted: false };
  delete config.providers[trimmed];
  saveModelsConfig(config, file);
  const settingsPath = getSettingsPath();
  const settings = readJsonFile(settingsPath);
  let cleanedDefault = false;
  if (settings.defaultProvider === trimmed) {
    delete settings.defaultProvider;
    if (settings.defaultModel !== undefined) delete settings.defaultModel;
    if (settings.defaultThinkingLevel !== undefined) delete settings.defaultThinkingLevel;
    cleanedDefault = true;
    writeJsonFile(settingsPath, settings);
  }
  return { file, name: trimmed, deleted: true, cleanedDefault };
}

export function listProviders(file = getModelsPath(), options = {}) {
  const config = loadModelsConfig(file);
  return Object.entries(config.providers).map(([id, provider]) => {
    const models = Array.isArray(provider.models) ? provider.models : [];
    const item = {
      id,
      api: provider.api || "",
      baseUrl: provider.baseUrl || "",
      ...(supportsProviderTransport(provider.api) ? { transport: provider.transport === "websocket" ? "websocket" : "sse" } : {}),
      ...(provider.maxTokens !== undefined ? { maxTokens: provider.maxTokens } : {}),
      models: models.map((model) => model.id),
      modelConfigs: models.map((model) => ({
        id: model.id,
        ...(model.input === undefined ? {} : { input: [...model.input] }),
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
        reasoning: Boolean(model.reasoning),
        ...(model.reasoningEffort !== undefined ? { reasoningEffort: model.reasoningEffort } : {}),
        default: Boolean(model.default),
      })),
      defaultModel: models.find((model) => model.default)?.id ?? models[0]?.id ?? "",
      hasApiKey: Boolean(provider.apiKey),
    };
    if (options.includeSecrets) item.apiKey = provider.apiKey || "";
    return item;
  });
}

export function saveDefaultProviderSelection(selection, file = getSettingsPath()) {
  const config = readJsonFile(file);
  config.defaultProvider = selection.provider;
  config.defaultModel = selection.model;
  config.defaultThinkingLevel = normalizeThinkingLevel(selection.thinkingLevel, DEFAULT_THINKING_LEVEL);
  writeJsonFile(file, config);
  return { file, config };
}

export function getDefaultProviderSelection(file = getSettingsPath()) {
  const config = readJsonFile(file);
  if (config.defaultProvider && config.defaultModel) {
    return { provider: config.defaultProvider, model: config.defaultModel, thinkingLevel: normalizeThinkingLevel(config.defaultThinkingLevel, DEFAULT_THINKING_LEVEL) };
  }
  if (file === getSettingsPath()) {
    const legacy = readJsonFile(getAxumConfigPath());
    if (legacy.defaultProvider && legacy.defaultModel) {
      return { provider: legacy.defaultProvider, model: legacy.defaultModel, thinkingLevel: DEFAULT_THINKING_LEVEL };
    }
  }
  return undefined;
}

export function ensureDefaultProviderReasoningSupport(selection, file = getModelsPath()) {
  const thinkingLevel = normalizeThinkingLevel(selection?.thinkingLevel, DEFAULT_THINKING_LEVEL);
  if (!selection?.provider || !selection?.model || thinkingLevel === "off") return { changed: false };
  const config = loadModelsConfig(file);
  const provider = config.providers[selection.provider];
  const model = Array.isArray(provider?.models)
    ? provider.models.find((item) => item.id === selection.model || item.name === selection.model)
    : undefined;
  if (!provider || !model) return { changed: false };

  let changed = false;
  if (model.reasoning !== true) {
    model.reasoning = true;
    changed = true;
  }
  // The baseline map carries the hardcoded xhigh/max rungs, so the built-in
  // /thinking selector offers them. A curated or upstream-declared map keeps
  // its own rungs; only the legacy five-level baseline written by older Axum
  // builds is upgraded in place.
  const map = thinkingLevelMap();
  const current = model.thinkingLevelMap;
  if (current === undefined || current === null || typeof current !== "object") {
    model.thinkingLevelMap = map;
    changed = true;
  } else if (isLegacyThinkingLevelMap(current)) {
    model.thinkingLevelMap = { ...current, ...map };
    changed = true;
  }
  if (provider.compat?.supportsReasoningEffort === false) {
    delete provider.compat.supportsReasoningEffort;
    if (Object.keys(provider.compat).length === 0) delete provider.compat;
    changed = true;
  }
  if (changed) saveModelsConfig(config, file);
  return { changed, file, provider: selection.provider, model: selection.model, thinkingLevel };
}

export function readSettingsRaw(file = getSettingsPath()) {
  if (!fs.existsSync(file)) return { exists: false, path: file, content: "", json: {}, parseError: null };
  const content = fs.readFileSync(file, "utf8");
  let parsed = {};
  let parseError = null;
  if (content.trim()) {
    try {
      parsed = JSON.parse(content);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        parseError = `Expected a JSON object, got ${Array.isArray(parsed) ? "array" : typeof parsed}`;
        parsed = {};
      }
    } catch (error) {
      parseError = error.message;
    }
  }
  return { exists: true, path: file, content, json: parsed, parseError };
}

export function getRetrySettings(file = getSettingsPath()) {
  const config = readJsonFile(file);
  const retry = config.retry || {};
  return {
    enabled: retry.enabled === undefined ? false : Boolean(retry.enabled),
    maxRetries: typeof retry.maxRetries === "number" && Number.isFinite(retry.maxRetries) ? retry.maxRetries : 3,
    baseDelayMs: typeof retry.baseDelayMs === "number" && Number.isFinite(retry.baseDelayMs) ? retry.baseDelayMs : 2000,
    fixedDelayMs: typeof retry.fixedDelayMs === "number" && Number.isFinite(retry.fixedDelayMs) ? retry.fixedDelayMs : 3000,
  };
}

export function saveRetrySettings({ enabled, maxRetries, baseDelayMs, fixedDelayMs } = {}, file = getSettingsPath()) {
  const config = readJsonFile(file);
  config.retry = {
    ...(config.retry || {}),
    enabled: Boolean(enabled),
    maxRetries: positiveNumber(maxRetries, 3, "Max retries"),
    baseDelayMs: positiveNumber(baseDelayMs, 2000, "Base delay"),
    fixedDelayMs: positiveNumber(fixedDelayMs, 3000, "Fixed delay"),
  };
  writeJsonFile(file, config);
  return { file, retry: getRetrySettings(file) };
}

const STEERING_MODES = ["all", "one-at-a-time"];

export function getSteeringMode(file = getSettingsPath()) {
  const config = readJsonFile(file);
  return {
    mode: STEERING_MODES.includes(config.steeringMode) ? config.steeringMode : "one-at-a-time",
    available: STEERING_MODES,
  };
}

export function saveSteeringMode(mode, file = getSettingsPath()) {
  if (!STEERING_MODES.includes(mode)) throw new Error(`Unsupported steering mode: ${mode}`);
  const config = readJsonFile(file);
  config.steeringMode = mode;
  writeJsonFile(file, config);
  return { file, mode: mode, available: STEERING_MODES };
}

export function exportProviders(file = getModelsPath(), settingsFile = getSettingsPath()) {
  const config = loadModelsConfig(file);
  const selection = getDefaultProviderSelection(settingsFile) || {};
  return {
    ...config,
    defaultProvider: selection.provider || "",
    defaultModel: selection.model || "",
    defaultThinkingLevel: selection.thinkingLevel || DEFAULT_THINKING_LEVEL,
  };
}

function isValidImportedProvider(provider) {
  return Boolean(
    provider && typeof provider === "object" && !Array.isArray(provider)
    && String(provider.baseUrl || "").trim(),
  );
}

function normalizeImportedProvider(provider) {
  const normalized = { ...provider };
  if (!normalized.api) normalized.api = DEFAULT_API_FORM;
  return normalized;
}

function safeThinkingLevel(value, fallback) {
  const level = String(value ?? "").trim().toLowerCase();
  return THINKING_LEVELS.includes(level) ? level : fallback;
}

function restoreImportedDefault({ config, current, overwrite, settingsFile }) {
  const provider = String(config.defaultProvider || "").trim();
  const model = String(config.defaultModel || "").trim();
  if (!provider || !model) return false;
  if (!Object.prototype.hasOwnProperty.call(current.providers, provider)) return false;
  const record = current.providers[provider];
  const models = Array.isArray(record.models) ? record.models : [];
  if (!models.some((entry) => entry && (entry.id === model || entry.name === model))) return false;
  const existing = getDefaultProviderSelection(settingsFile) || {};
  if (existing.provider && !overwrite) return false;
  saveDefaultProviderSelection(
    { provider, model, thinkingLevel: safeThinkingLevel(config.defaultThinkingLevel, DEFAULT_THINKING_LEVEL) },
    settingsFile,
  );
  return true;
}

export function importProviders({ config = {}, overwrite = false } = {}, file = getModelsPath(), settingsFile = getSettingsPath()) {
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Invalid config: expected an object");
  if (!config.providers || typeof config.providers !== "object" || Array.isArray(config.providers)) throw new Error("Invalid config: missing providers object");
  const current = loadModelsConfig(file);
  let added = 0, skipped = 0, replaced = 0, rejected = 0;
  for (const [name, provider] of Object.entries(config.providers)) {
    if (current.providers[name] && !overwrite) { skipped += 1; continue; }
    if (!isValidImportedProvider(provider)) { rejected += 1; continue; }
    if (current.providers[name]) replaced += 1;
    else added += 1;
    current.providers[name] = normalizeImportedProvider(provider);
  }
  saveModelsConfig(current, file);
  const defaultRestored = restoreImportedDefault({ config, current, overwrite, settingsFile });
  return { added, skipped, replaced, rejected, total: Object.keys(current.providers).length, defaultRestored };
}

function extractModelConfigs(json) {
  const rows = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : [];
  const models = new Map();
  for (const row of rows) {
    const id = String(typeof row === "string" ? row : row?.id ?? row?.name ?? row?.model ?? "").trim();
    if (!id) continue;
    const contextWindow = modelContextFromMetadata(row);
    if (!models.has(id) || contextWindow !== undefined) {
      models.set(id, { id, ...(contextWindow === undefined ? {} : { contextWindow }) });
    }
  }
  return [...models.keys()].sort().map(id => models.get(id));
}

export async function fetchOpenAICompatibleModels({ baseUrl, apiKey, timeoutMs = 15000, includeMetadata = false }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const normalized = normalizeBaseUrl(baseUrl);
    const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    
    // 读取用户配置的 User-Agent
    const customUserAgent = getUserAgent();
    if (customUserAgent) {
      headers["User-Agent"] = customUserAgent;
    }
    
    const response = await fetch(`${normalized}/models`, {
      headers,
      signal: controller.signal,
    });
    const text = await response.text();
    if (response.status === 404) throw new Error(`GET /models failed: HTTP 404 — this service may not implement the /models endpoint`);
    if (response.status === 401 || response.status === 403) throw new Error(`GET /models failed: HTTP ${response.status} — check your API key or auth header`);
    if (!response.ok) throw new Error(`GET /models failed: HTTP ${response.status} ${text.slice(0, 240)}`);
    let json;
    try { json = JSON.parse(text); } catch (error) { throw new Error(`GET /models returned invalid JSON: ${error.message}`); }
    const modelConfigs = extractModelConfigs(json);
    if (!modelConfigs.length) throw new Error("GET /models returned no model ids");
    const models = modelConfigs.map(model => model.id);
    return includeMetadata ? { models, modelConfigs } : models;
  } finally {
    clearTimeout(timeout);
  }
}

const SUPPORTED_LANGUAGES = ["en", "ja", "zh"];

export function getLanguagePreference(file = getSettingsPath()) {
  const config = readJsonFile(file);
  const lang = config.language;
  return SUPPORTED_LANGUAGES.includes(lang) ? lang : "en";
}

export function saveLanguagePreference(language, file = getSettingsPath()) {
  if (!SUPPORTED_LANGUAGES.includes(language)) throw new Error(`Unsupported language: ${language}`);
  const config = readJsonFile(file);
  config.language = language;
  writeJsonFile(file, config);
  return { file, language };
}

const DEFAULT_TUI_MODE = "fullscreen";

export function getTuiMode(file = getSettingsPath()) {
  const config = readJsonFile(file);
  const mode = config.tuiMode;
  return typeof mode === "string" ? mode : DEFAULT_TUI_MODE;
}

export function saveTuiMode(mode, file = getSettingsPath()) {
  if (typeof mode !== "string") throw new Error("tuiMode must be a string");
  const config = readJsonFile(file);
  config.tuiMode = mode;
  writeJsonFile(file, config);
  return { file, mode };
}

export function getCommandRetentionSettings(file = getSettingsPath()) {
  const config = readJsonFile(file);
  return {
    retainTemporaryCommands: config.retainTemporaryCommands === true,
  };
}

export function saveCommandRetentionSettings(enabled, file = getSettingsPath()) {
  const config = readJsonFile(file);
  config.retainTemporaryCommands = Boolean(enabled);
  writeJsonFile(file, config);
  return { file, retainTemporaryCommands: Boolean(enabled) };
}

export function ensureTuiModeDefault(file = getSettingsPath()) {
  const config = readJsonFile(file);
  if (!config.tuiMode) {
    config.tuiMode = DEFAULT_TUI_MODE;
    writeJsonFile(file, config);
  }
}

export function getWebSearchConfigPath(env = process.env) {
  if (env.PI_CODING_AGENT_DIR) return path.join(expandTilde(env.PI_CODING_AGENT_DIR), "web-search.json");
  return path.join(os.homedir(), ".pi", "web-search.json");
}

const DEFAULT_WEB_SEARCH_WORKFLOW = "none";

export function ensureWebSearchWorkflowDefault(file = getWebSearchConfigPath()) {
  let config;
  try {
    config = readJsonFile(file);
  } catch (error) {
    // Never overwrite a user file that holds unparseable JSON; pi-web-access
    // itself falls back to defaults in that case.
    console.error(`Skipping web-search workflow default: ${error.message}`);
    return { file, seeded: false };
  }
  if (config.workflow !== undefined) return { file, seeded: false };
  config.workflow = DEFAULT_WEB_SEARCH_WORKFLOW;
  writeJsonFile(file, config);
  return { file, seeded: true };
}

export function getSubagentConfigPath(env = process.env) {
  if (env.PI_CODING_AGENT_DIR) return path.join(expandTilde(env.PI_CODING_AGENT_DIR), "extensions", "subagent", "config.json");
  return path.join(os.homedir(), ".pi", "agent", "extensions", "subagent", "config.json");
}

// pi-subagents' under-editor async widget (the "async subagent worker · background"
// header row) is opt-out via config.asyncWidget, and background-by-default launches
// are opt-out via config.asyncByDefault; seed both off defaults so users get a
// foreground-first out-of-box experience. Only fills missing keys: explicit
// asyncWidget/asyncByDefault values from the user always win.
export function ensureSubagentForegroundDefaults(file = getSubagentConfigPath()) {
  let config;
  try {
    config = readJsonFile(file);
  } catch (error) {
    // Never overwrite a user file that holds unparseable JSON; pi-subagents
    // itself falls back to defaults in that case.
    console.error(`Skipping subagent foreground defaults: ${error.message}`);
    return { file, seeded: false };
  }
  let seeded = false;
  if (config.asyncWidget === undefined) {
    config.asyncWidget = false;
    seeded = true;
  }
  if (config.asyncByDefault === undefined) {
    config.asyncByDefault = false;
    seeded = true;
  }
  if (seeded) writeJsonFile(file, config);
  return { file, seeded };
}

export function getUserAgent(file = getAxumConfigPath()) {
  const config = readJsonFile(file);
  return config.userAgent || null;
}

export function saveUserAgent(userAgent, file = getAxumConfigPath()) {
  const config = readJsonFile(file);
  config.userAgent = userAgent || null;
  writeJsonFile(file, config);
}

/**
 * Get User-Agent presets from config file
 * @param {string} [file] - Optional config file path
 * @returns {Array} Array of preset objects with key, name, and value
 */
export function getUAPresets(file = getAxumConfigPath()) {
  const config = readJsonFile(file);
  if (!config.presets || !Array.isArray(config.presets) || config.presets.length === 0) {
    return getDefaultUAPresets();
  }
  return config.presets;
}

/**
 * Get default UA presets
 * @returns {Array} Default preset list
 */
function getDefaultUAPresets() {
  return [
    { key: "codex", name: "Codex CLI", value: "codex_cli_rs/0.125.0 (Ubuntu 22.4.0; x86_64) xterm-256color" },
    { key: "claude", name: "Claude Code", value: "claude-code-cli/1.0.0" },
  ];
}

/**
 * Add a new UA preset to config file
 * @param {string} key - Preset key (e.g., 'myapp')
 * @param {string} name - Display name (e.g., 'My App')
 * @param {string} value - User-Agent string
 * @param {string} [file] - Optional config file path
 */
export function addUAPreset(key, name, value, file = getAxumConfigPath()) {
  const config = readJsonFile(file);
  if (!config.presets || !Array.isArray(config.presets)) {
    config.presets = getDefaultUAPresets();
  }
  // Check if key already exists
  const existingIndex = config.presets.findIndex(p => p.key === key);
  if (existingIndex >= 0) {
    // Update existing preset
    config.presets[existingIndex] = { key, name, value };
  } else {
    // Add new preset
    config.presets.push({ key, name, value });
  }
  writeJsonFile(file, config);
}

