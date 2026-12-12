import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { patchPiJitiLazyLoader } from "../src/bundled-pi-patches.js";

const modernLoader = `
const usesEmbeddedModules = false;
const isTypeScriptSourceRuntime = false;
const extensionCache = new Map();
const isCurrentCacheToken = token => token !== undefined;
let jitiLoads = 0;
async function getCreateJiti() {
    jitiLoads++;
    return () => ({ import: async () => () => "jiti" });
}
export const getJitiLoads = () => jitiLoads;
export async function loadExtensionModule(extensionPath, cacheToken) {
    if (isCurrentCacheToken(cacheToken)) {
        const factory = extensionCache.get(extensionPath);
        if (factory) return factory;
    }
    const createJitiImpl = await getCreateJiti();
    const jiti = createJitiImpl(import.meta.url, { moduleCache: false });
    const module = await jiti.import(extensionPath, { default: true });
    if (typeof module !== "function") return undefined;
    if (isCurrentCacheToken(cacheToken)) extensionCache.set(extensionPath, module);
    return module;
}
`;

async function fixture(t, source = modernLoader) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-native-startup-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, "loader.mjs");
    fs.writeFileSync(file, patchPiJitiLazyLoader(source));
    return { root, loader: await import(pathToFileURL(file).href) };
}

test("Pi 1.7 native compiled entries never initialize jiti", async t => {
    const { root, loader } = await fixture(t);
    const entry = path.join(root, "extension.mjs");
    fs.writeFileSync(entry, 'export default () => "native";');
    const factory = await loader.loadExtensionModule(entry, {});
    assert.equal(factory(), "native");
    assert.equal(await loader.loadExtensionModule(entry, {}), factory);
    assert.equal(loader.getJitiLoads(), 0);
    const patched = patchPiJitiLazyLoader(modernLoader);
    assert.equal(patchPiJitiLazyLoader(patched), patched);
});

test("native startup preserves TS and embedded-module jiti loading", async t => {
    const regular = await fixture(t);
    for (const suffix of ["ts", "tsx", "mts", "cts", "jsx"]) {
        assert.equal((await regular.loader.loadExtensionModule(path.join(regular.root, `extension.${suffix}`)))(), "jiti");
    }
    assert.equal(regular.loader.getJitiLoads(), 5);
    for (const flag of ["usesEmbeddedModules", "isTypeScriptSourceRuntime"]) {
        const { root, loader } = await fixture(t, modernLoader.replace(`const ${flag} = false;`, `const ${flag} = true;`));
        assert.equal((await loader.loadExtensionModule(path.join(root, "extension.js")))(), "jiti");
        assert.equal(loader.getJitiLoads(), 1);
    }
});

test("native startup falls back for module resolution but does not hide extension exceptions", async t => {
    const { root, loader } = await fixture(t);
    assert.equal((await loader.loadExtensionModule(path.join(root, "missing.js")))(), "jiti");
    assert.equal(loader.getJitiLoads(), 1);
    const entry = path.join(root, "broken.mjs");
    fs.writeFileSync(entry, 'throw new Error("extension initialization failed");');
    await assert.rejects(loader.loadExtensionModule(entry), /extension initialization failed/);
    assert.equal(loader.getJitiLoads(), 1);
});

test("native startup supports CommonJS factories and rejects non-functions", async t => {
    const { root, loader } = await fixture(t);
    const entry = path.join(root, "extension.cjs");
    fs.writeFileSync(entry, 'module.exports = () => "commonjs";');
    assert.equal((await loader.loadExtensionModule(entry))(), "commonjs");
    const invalid = path.join(root, "invalid.mjs");
    fs.writeFileSync(invalid, "export default 42;");
    assert.equal(await loader.loadExtensionModule(invalid), undefined);
    assert.equal(loader.getJitiLoads(), 0);
});
