import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { listSessions, readSession } from "../src/session-store.js";
import { patchPiPromptCommandLabel } from "../src/bundled-pi-patches.js";
import { getBundledPiNodeModules } from "../src/bundled-pi-cache.js";

const patchSource = fs.readFileSync(new URL("../src/bundled-pi-patches.js", import.meta.url), "utf8");
const interactiveSource = fs.readFileSync(new URL("../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js", import.meta.url), "utf8");
const bundledModules = getBundledPiNodeModules();
const agentFile = path.join(bundledModules, "@earendil-works/pi-coding-agent/dist/core/agent-session.js");
const queueFixture = `class Session {
    async _queueFollowUp(text, images, options) {
        const label = options?.commandLabel;
        const queued = label ? { label, input: options.commandInput ?? label } : text;
        this._followUpMessages.push(queued);
        const message = { role: "user", content: [{ type: "text", text }], timestamp: Date.now() };
        if (label) Object.assign(message, { commandLabel: label, commandInput: queued.input });
        this.agent.followUp(message);
    }
    getFollowUpMessages() {
        return this._followUpMessages.map(queued => queued.label ?? queued);
    }
    clearQueue() {
        const followUp = this._followUpMessages.map(queued => queued.input ?? queued);
        this._followUpMessages = [];
        this.agent.clearAllQueues();
        return { steering: [], followUp };
    }
}
// AXUM_PI_PROMPT_COMMAND_LABEL
`;
const agentSource = fs.existsSync(agentFile) ? fs.readFileSync(agentFile, "utf8") : queueFixture;
const expanded = "Private template instructions\n\nadd login";
const command = { role: "user", commandLabel: "/plan", commandInput: "/plan add login", content: [{ type: "text", text: expanded }] };

test("named Hook display keeps labels separate from prompt content in exports and previews", () => {
  const hook = { role: "user", commandLabel: "Task summary", commandInput: "Task summary", content: [{ type: "text", text: "Private Hook prompt" }], timestamp: 1 };
  const preview = patch("patchPiPromptCommandSessionPreview", "function view(message) { const textContent = extractTextContent(message); return textContent; }");
  const view = new Function("extractTextContent", `${preview}; return view;`)(() => "Private Hook prompt");
  assert.equal(view(hook), "Task summary");
  const exportSource = patch("patchPiPromptCommandExport", "function exported(sessionData) { return JSON.stringify(sessionData); }");
  const exported = new Function(`${exportSource}; return exported;`)();
  const html = exported({ entries: [{ type: "message", message: hook }] });
  assert.ok(html.includes("Task summary")); assert.ok(!html.includes("Private Hook prompt"));
  assert.equal(hook.content[0].text, "Private Hook prompt");
});

function patch(name, content) {
  const source = patchSource.match(new RegExp(`(?:export )?function ${name}\\(content\\) \\{[\\s\\S]*?\\n\\}`))?.[0];
  assert.ok(source, `missing patch ${name}`);
  return new Function(`return (${source.replace(/^export /, "")});`)()(content);
}

function method(source, name) {
  const body = source.match(new RegExp(`^    (?:async )?${name}\\([^\\n]*\\) \\{[\\s\\S]*?^    \\}`, "m"))?.[0];
  assert.ok(body, `missing SDK method ${name}`);
  return body;
}

test("actual Pi message rendering shows the original command without populating template history", () => {
  const patched = patch("patchPiPromptCommandDisplay", interactiveSource);
  assert.equal(patch("patchPiPromptCommandDisplay", patched), patched);
  const history = [], rendered = [];
  class Component { constructor(text) { this.text = text; } }
  const Renderer = new Function("Spacer", "UserMessageComponent", "parseSkillBlock", `return class {
${method(patched, "getUserMessageText")}
${method(patched, "addMessageToChat")}
};`)(Component, Component, () => null);
  const renderer = new Renderer();
  Object.assign(renderer, {
    chatContainer: { children: [], addChild: component => rendered.push(component.text) },
    editor: { addToHistory: text => history.push(text) },
    getMarkdownThemeWithSettings() {}, getMarkdownTransformers() {},
  });
  assert.equal(renderer.getUserMessageText(command), command.commandInput);
  renderer.addMessageToChat(command, { populateHistory: true });
  assert.deepEqual(rendered, [command.commandInput]);
  assert.deepEqual(history, []);
  renderer.addMessageToChat({ ...command, commandInput: undefined }, { populateHistory: true });
  assert.equal(rendered.at(-1), "/plan");
  assert.deepEqual(history, []);
  renderer.addMessageToChat({ role: "user", content: "ordinary\ninput" }, { populateHistory: true });
  assert.deepEqual(history, ["ordinary\ninput"]);
  assert.equal(command.content[0].text, expanded, "display must not change the model prompt");
});

test("queued prompt commands display and restore original input, including repeated command names", async () => {
  const patched = patchPiPromptCommandLabel(agentSource);
  assert.match(patched, /queued\.input \?\? queued\.label \?\? queued/, "actual SDK anchors must match");
  assert.equal(patchPiPromptCommandLabel(patched), patched);
  const Session = new Function(`return class {
${method(patched, "_queueFollowUp")}
${method(patched, "getFollowUpMessages")}
${method(patched, "clearQueue")}
};`)();
  const messages = [], session = new Session();
  session._followUpMessages = []; session._steeringMessages = [];
  session._emitQueueUpdate = () => {};
  session.agent = { followUp: message => messages.push(message), clearAllQueues() {} };
  for (const input of ["/plan add login", "/plan add logout", "/plan"]) {
    await session._queueFollowUp(expanded, [], { commandLabel: "/plan", commandInput: input });
  }
  await session._queueFollowUp("ordinary", []);
  assert.deepEqual(session.getFollowUpMessages(), ["/plan add login", "/plan add logout", "/plan", "ordinary"]);
  assert.deepEqual(messages.map(message => message.content[0].text), [expanded, expanded, expanded, "ordinary"]);
  assert.deepEqual(session.clearQueue().followUp, ["/plan add login", "/plan add logout", "/plan", "ordinary"]);
  assert.deepEqual(session.getFollowUpMessages(), []);
});

test("session and tree previews prefer the original command and remain idempotent", () => {
  const preview = 'function view(message) { const textContent = extractTextContent(message); return textContent; }';
  const patched = patch("patchPiPromptCommandSessionPreview", preview);
  const view = new Function("extractTextContent", `${patched}; return view;`)(() => expanded);
  assert.equal(view(command), command.commandInput);
  assert.equal(view({ ...command, commandInput: undefined }), "/plan");
  assert.equal(view({ role: "assistant", content: expanded }), expanded);
  assert.equal(patch("patchPiPromptCommandSessionPreview", patched), patched);
  const tree = `class Tree {
    preview(msg) { const msgWithContent = msg; const content = normalize(this.extractContent(msgWithContent.content)); return content; }
    search(msg) { const parts = []; parts.push(this.extractContent(msg.content)); return parts.join(""); }
    full(entry) { let text; text = this.extractFullContent(entry.message.content); return text; }
  }`;
  const treePatched = patch("patchPiPromptCommandTree", tree);
  assert.equal(patch("patchPiPromptCommandTree", treePatched), treePatched);
  const Tree = new Function("normalize", `${treePatched}; return Tree;`)(text => text);
  const instance = new Tree();
  instance.extractContent = instance.extractFullContent = () => expanded;
  assert.equal(instance.preview(command), command.commandInput);
  assert.equal(instance.search(command), command.commandInput);
  assert.equal(instance.full({ message: command }), command.commandInput);
});

test("HTML export includes the user requirement but not the expanded command template", () => {
  const source = 'function exported(sessionData) { return JSON.stringify(sessionData); }';
  const patched = patch("patchPiPromptCommandExport", source);
  assert.equal(patch("patchPiPromptCommandExport", patched), patched);
  const exported = new Function(`${patched}; return exported;`)();
  const result = exported({ entries: [{ type: "message", message: command }, { type: "message", message: { role: "assistant", content: "reply" } }] });
  assert.equal(JSON.parse(result).entries[0].message.content[0].text, command.commandInput);
  assert.ok(!result.includes("Private template"));
  assert.equal(JSON.parse(result).entries[1].message.content, "reply");
});

test("cached short-label display patches upgrade without nesting or changing prompts", () => {
  const legacy = {
    patchPiPromptCommandDisplay: 'if (message.commandLabel) return message.commandLabel;',
    patchPiPromptCommandSessionPreview: 'const textContent = (message.role === "user" && message.commandLabel) || extractTextContent(message);',
    patchPiPromptCommandTree: 'const content = msg.commandLabel ?? normalize(this.extractContent(msgWithContent.content));',
    patchPiPromptCommandExport: 'text: entry.message.commandLabel }',
  };
  for (const [name, source] of Object.entries(legacy)) {
    const patched = patch(name, source);
    assert.ok(patched.includes("commandInput"), `${name} must upgrade old cached code`);
    assert.equal(patch(name, patched), patched);
  }
});

test("Web session listing and reading show requirements saved with legacy short labels", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-command-display-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = { PI_CODING_AGENT_DIR: root }, dir = path.join(root, "sessions", "project");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "command.jsonl"), [
    { type: "session", id: "command", cwd: root, timestamp: "2024-01-01T00:00:00Z", version: 3 },
    { type: "message", id: "m", message: command },
  ].map(entry => JSON.stringify(entry)).join("\n") + "\n");
  assert.equal((await listSessions({ env })).projects[0].sessions[0].summary, command.commandInput);
  assert.equal(readSession({ file: "project/command.jsonl", env }).messages[0].text, command.commandInput);
});
