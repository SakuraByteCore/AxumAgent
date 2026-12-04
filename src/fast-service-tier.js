import fs from "node:fs";
import path from "node:path";
import { getAxumConfigPath } from "./provider-config.js";

const OPENAI_APIS = new Set(["openai-completions", "openai-responses"]);
// Keep legacy fastModels arrays readable by older Axum versions.
const TIER_KEYS = { fast: "fastModels", ultrafast: "ultrafastModels" };

export function supportsFastServiceTier(api) {
  return OPENAI_APIS.has(api);
}

function readConfig(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

function modelIds(config, key, provider) {
  const ids = config[key]?.[provider];
  return Array.isArray(ids) ? ids : [];
}

export function readFastModels(file = getAxumConfigPath()) {
  const { fastModels } = readConfig(file);
  return fastModels && typeof fastModels === "object" && !Array.isArray(fastModels) ? fastModels : {};
}

export function readFastTierConfig(file = getAxumConfigPath()) {
  const { fastModels, ultrafastModels } = readConfig(file);
  return { fastModels, ultrafastModels };
}

export function modelFastTier(config, provider, id) {
  if (modelIds(config, TIER_KEYS.ultrafast, provider).includes(id)) return "ultrafast";
  return modelIds(config, TIER_KEYS.fast, provider).includes(id) ? "fast" : "off";
}

function updateTierModels(config, provider, modelsByTier, { file, originalName }) {
  for (const [tier, key] of Object.entries(TIER_KEYS)) {
    const providers = { ...config[key] };
    if (originalName && originalName !== provider) delete providers[originalName];
    const ids = modelsByTier[tier];
    delete providers[provider];
    config[key] = ids.length ? { ...providers, [provider]: [...new Set(ids)] } : providers;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
}

// Axum-owned metadata stays outside models.json: the SDK validates that schema.
export function saveProviderFastTier(provider, models, tier, { file = getAxumConfigPath(), originalName } = {}) {
  updateTierModels(readConfig(file), provider, {
    fast: tier === "fast" ? models : [],
    ultrafast: tier === "ultrafast" ? models : [],
  }, { file, originalName });
}

export function saveFastModels(provider, models, enabled, file, originalName) {
  saveProviderFastTier(provider, models, enabled === true ? "fast" : "off", { file, originalName });
}

// 缓存内 companion 通过 preload 的进程桥复用此控制器。
export const fastControl = {
  sdkDecorated: false,
  status(model) {
    const supported = supportsFastServiceTier(model.api);
    const tier = modelFastTier(readFastTierConfig(), model.provider, model.id);
    return { enabled: tier !== "off", supported };
  },
  set(model, enabled) {
    if (enabled && !supportsFastServiceTier(model.api)) throw new Error("当前协议不支持 Fast 注入");
    const file = getAxumConfigPath();
    const config = readConfig(file);
    const fast = modelIds(config, TIER_KEYS.fast, model.provider).filter(id => id !== model.id);
    const ultrafast = modelIds(config, TIER_KEYS.ultrafast, model.provider).filter(id => id !== model.id);
    if (enabled) fast.push(model.id);
    updateTierModels(config, model.provider, { fast, ultrafast }, { file });
  },
};

// Runs after extension payload hooks, on every attempt/continuation.
export function applyFastServiceTier(payload, model, file = getAxumConfigPath()) {
  if (!supportsFastServiceTier(model?.api) || !payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const tier = modelFastTier(readFastTierConfig(file), model.provider, model.id);
  // Off leaves service_tier set by other extensions or adapters untouched.
  return tier === "off" ? payload : { ...payload, service_tier: tier };
}
