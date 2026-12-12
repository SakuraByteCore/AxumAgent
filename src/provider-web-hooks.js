import { HOOK_EVENTS } from "../plugin/pi-companion/hook-config.js";

export const hookTranslations = {
  en: { tabHooks: "Hooks", hooksGlobal: "Global Hooks", hooksPath: "Configuration", hooksSource: "Read source", hooksLegacy: "Legacy source. Save writes to the new path; create referenced files there first.", hooksEmpty: "No global Hooks configured.", hooksFilesEmpty: "No Hook files yet.", hooksNew: "New Hook", hooksNewFile: "New file", hooksFiles: "Hook files", hooksName: "Name", hooksEvent: "Lifecycle", hooksAction: "Action", hooksEnabled: "Enabled", hooksDisableAll: "Disable all Hooks", hooksSaveSettings: "Save Hook settings", hooksMatcher: "Matcher (regular expression)", hooksTimeout: "Command timeout (seconds)", hooksCommand: "Command (saving does not execute it)", hooksPromptSource: "Prompt source", hooksFileSource: "File", hooksInline: "Inline prompt", hooksPrompt: "Prompt", hooksFilename: "File name", hooksContent: "File content", hooksSave: "Save Hook", hooksSaveFile: "Save file", hooksDelete: "Delete Hook", hooksDeleteFile: "Delete file", hooksRefresh: "Refresh", hooksSaved: "Saved", hooksDeleted: "Deleted", hooksUnsaved: "Unsaved changes", hooksDiscard: "Discard unsaved changes?", hooksDeleteConfirm: "Delete Hook {name}? Its file is retained.", hooksFileDeleteConfirm: "Delete file {name}? This cannot be undone. References are checked before deletion.", hooksTaskCompleted: "TaskCompleted · after successful final settlement (Axum)", hooksStop: "Stop · check before settlement", hooksPermission: "Saving does not grant execution permissions. Project Hooks are not shown here.", hooksSelectFile: "Select a prompt file", hooksNameRequired: "Enter a Hook name", hooksFileRequired: "Select a prompt file", hooksDirtyTitle: "Unsaved changes" },
  zh: { tabHooks: "Hooks", hooksGlobal: "全局 Hooks", hooksPath: "配置文件", hooksSource: "读取来源", hooksLegacy: "当前来自旧目录。保存写入新目录，请先在新目录创建引用文件。", hooksEmpty: "尚未配置全局 Hook。", hooksFilesEmpty: "尚无 Hook 文件。", hooksNew: "新增 Hook", hooksNewFile: "新增文件", hooksFiles: "Hook 文件", hooksName: "名称", hooksEvent: "生命周期", hooksAction: "动作", hooksEnabled: "启用", hooksDisableAll: "禁用全部 Hook", hooksSaveSettings: "保存 Hook 设置", hooksMatcher: "匹配条件（正则表达式）", hooksTimeout: "命令超时（秒）", hooksCommand: "命令（保存不会执行）", hooksPromptSource: "提示词来源", hooksFileSource: "文件", hooksInline: "内联提示词", hooksPrompt: "提示词", hooksFilename: "文件名", hooksContent: "文件内容", hooksSave: "保存 Hook", hooksSaveFile: "保存文件", hooksDelete: "删除 Hook", hooksDeleteFile: "删除文件", hooksRefresh: "刷新", hooksSaved: "已保存", hooksDeleted: "已删除", hooksUnsaved: "有未保存修改", hooksDiscard: "放弃未保存的修改？", hooksDeleteConfirm: "删除 Hook {name}？对应文件会保留。", hooksFileDeleteConfirm: "删除文件 {name}？此操作不可撤销，删除前会检查引用。", hooksTaskCompleted: "TaskCompleted · 任务成功结束且空闲后（Axum）", hooksStop: "Stop · 结束前检查", hooksPermission: "保存不授予执行权限。此处不显示项目 Hook。", hooksSelectFile: "选择提示词文件", hooksNameRequired: "请输入 Hook 名称", hooksFileRequired: "请选择提示词文件", hooksDirtyTitle: "未保存修改" },
  ja: { tabHooks: "Hooks", hooksGlobal: "グローバル Hooks", hooksPath: "設定ファイル", hooksSource: "読み込み元", hooksLegacy: "旧ディレクトリから読み込みました。保存先は新しい場所です。参照ファイルを先に作成してください。", hooksEmpty: "グローバル Hook はありません。", hooksFilesEmpty: "Hook ファイルはありません。", hooksNew: "Hook を追加", hooksNewFile: "ファイルを追加", hooksFiles: "Hook ファイル", hooksName: "名前", hooksEvent: "ライフサイクル", hooksAction: "アクション", hooksEnabled: "有効", hooksDisableAll: "すべての Hook を無効化", hooksSaveSettings: "Hook 設定を保存", hooksMatcher: "マッチャー（正規表現）", hooksTimeout: "コマンドのタイムアウト（秒）", hooksCommand: "コマンド（保存時は実行しません）", hooksPromptSource: "プロンプトの入力元", hooksFileSource: "ファイル", hooksInline: "インライン", hooksPrompt: "プロンプト", hooksFilename: "ファイル名", hooksContent: "ファイル内容", hooksSave: "Hook を保存", hooksSaveFile: "ファイルを保存", hooksDelete: "Hook を削除", hooksDeleteFile: "ファイルを削除", hooksRefresh: "更新", hooksSaved: "保存しました", hooksDeleted: "削除しました", hooksUnsaved: "未保存の変更", hooksDiscard: "未保存の変更を破棄しますか？", hooksDeleteConfirm: "Hook {name} を削除しますか？ファイルは残ります。", hooksFileDeleteConfirm: "ファイル {name} を削除しますか？元に戻せません。削除前に参照を確認します。", hooksTaskCompleted: "TaskCompleted · 正常終了して待機した後（Axum）", hooksStop: "Stop · 終了前の確認", hooksPermission: "保存しても実行権限は追加されません。プロジェクト Hook は表示しません。", hooksSelectFile: "プロンプトファイルを選択", hooksNameRequired: "Hook 名を入力してください", hooksFileRequired: "プロンプトファイルを選択してください", hooksDirtyTitle: "未保存の変更" }
};

export function hookMarkup() {
  return `<section class="tab-panel" id="hooksPanel" role="tabpanel" aria-labelledby="hooksTab" tabindex="0" hidden>
<h2 data-i18n="hooksGlobal">Global Hooks</h2>
<p class="hint" data-i18n="hooksPermission"></p>
<div class="field"><span data-i18n="hooksPath"></span><div id="hooksPath" class="path-box" tabindex="0"></div></div>
<div class="field"><span data-i18n="hooksSource"></span><div id="hooksSourcePath" class="path-box" tabindex="0"></div></div>
<p id="hooksLegacy" class="hint" data-i18n="hooksLegacy" hidden></p>
<div class="row"><label class="check-label"><input id="hooksDisableAll" type="checkbox"><span data-i18n="hooksDisableAll"></span></label><button class="btn secondary" id="saveHookSettings" type="button" data-i18n="hooksSaveSettings"></button><button class="btn secondary" id="refreshHooks" type="button" data-i18n="hooksRefresh"></button></div>
<div class="hook-grid">
<section><div class="section-actions"><h3 data-i18n="tabHooks"></h3><button id="newHook" class="btn secondary" type="button" data-i18n="hooksNew"></button></div><div id="hookList" class="hook-list"></div>
<div id="hookEditor" hidden>
<div class="field"><label for="hookName" data-i18n="hooksName"></label><input id="hookName" type="text"></div>
<div class="field"><label for="hookEvent" data-i18n="hooksEvent"></label><select id="hookEvent">${HOOK_EVENTS.map(event => `<option value="${event}">${event}</option>`).join("")}</select></div>
<div class="field"><label for="hookAction" data-i18n="hooksAction"></label><select id="hookAction" disabled><option value="command">command</option><option value="prompt">prompt</option></select></div>
<label class="check-label"><input id="hookEnabled" type="checkbox"><span data-i18n="hooksEnabled"></span></label>
<div class="field" id="hookMatcherField"><label for="hookMatcher" data-i18n="hooksMatcher"></label><input id="hookMatcher" type="text"></div>
<div id="hookCommandFields"><div class="field"><label for="hookCommand" data-i18n="hooksCommand"></label><textarea id="hookCommand" rows="4" spellcheck="false"></textarea></div><div class="field"><label for="hookTimeout" data-i18n="hooksTimeout"></label><input id="hookTimeout" type="number" min="0.01" max="60" step="any"></div></div>
<div id="hookPromptFields" hidden><div class="field"><label for="hookPromptSource" data-i18n="hooksPromptSource"></label><select id="hookPromptSource"><option value="file" data-i18n="hooksFileSource"></option><option value="inline" data-i18n="hooksInline"></option></select></div><div class="field" id="hookPromptFileField"><label for="hookPromptFile" data-i18n="hooksFilename"></label><select id="hookPromptFile"></select></div><div class="field" id="hookInlineField" hidden><label for="hookPrompt" data-i18n="hooksPrompt"></label><textarea id="hookPrompt" rows="6"></textarea></div></div>
<div class="row"><button id="saveHook" class="btn ok" type="button" data-i18n="hooksSave"></button><button id="deleteHook" class="btn secondary" type="button" data-i18n="hooksDelete"></button></div></div></section>
<section><div class="section-actions"><h3 data-i18n="hooksFiles"></h3><button id="newHookFile" class="btn secondary" type="button" data-i18n="hooksNewFile"></button></div><div id="hookFileList" class="hook-list"></div>
<div id="hookFileEditor" hidden><div class="field"><label for="hookFilename" data-i18n="hooksFilename"></label><input id="hookFilename" type="text" placeholder="task-summary.md"></div><div id="hookFilePath" class="path-box" tabindex="0"></div><div class="field"><label for="hookFileContent" data-i18n="hooksContent"></label><textarea id="hookFileContent" rows="14" spellcheck="false"></textarea></div><div class="row"><button id="saveHookFile" class="btn ok" type="button" data-i18n="hooksSaveFile"></button><button id="deleteHookFile" class="btn secondary" type="button" data-i18n="hooksDeleteFile"></button></div></div></section>
</div><div id="hooksStatus" class="status" role="status" aria-live="polite"></div></section>`;
}

// This function is embedded into the existing page, which supplies $, T, apiFetch and confirmDialog.
function hookClient() {
  let loaded = false, snapshot, fileRows = [], selection, openedFile;
  let hookDirty = false, fileDirty = false, documentDirty = false, fileGeneration = 0;
  const status = (text, error = false) => { $("hooksStatus").textContent = text; $("hooksStatus").className = "status" + (error ? " err" : ""); };
  const isDirty = () => hookDirty || fileDirty || documentDirty;
  async function discard() { return !isDirty() || await confirmDialog(T("hooksDirtyTitle"), T("hooksDiscard"), T("modalConfirm")); }
  async function request(url, body) {
    const response = await apiFetch(url, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    return result;
  }
  function bind(id, action) {
    $(id).onclick = async () => {
      const button = $(id); if (button.disabled) return;
      button.disabled = true; button.setAttribute("aria-busy", "true");
      try { await action(); } catch (error) { status(error.message, true); }
      finally { button.disabled = false; button.setAttribute("aria-busy", "false"); }
    };
  }
  function itemButton(container, label, selected, action) {
    const button = document.createElement("button");
    button.type = "button"; button.className = "hook-item"; button.textContent = label;
    button.setAttribute("aria-pressed", String(selected)); button.onclick = () => action().catch(error => status(error.message, true));
    container.appendChild(button);
  }
  function render() {
    if (!loaded) return;
    $("hooksPath").textContent = snapshot.path; $("hooksSourcePath").textContent = snapshot.sourcePath;
    $("hooksLegacy").hidden = !snapshot.legacy;
    if (!documentDirty) $("hooksDisableAll").checked = snapshot.config.disableAllHooks === true;
    const list = $("hookList"); list.replaceChildren();
    for (const [event, groups] of Object.entries(snapshot.config.hooks || {})) groups.forEach((group, groupIndex) => group.hooks.forEach((hook, index) => {
      const label = `${hook.name || event} · ${event} · ${hook.type} · ${hook.enabled === false ? "○" : "●"}`;
      itemButton(list, label, selection?.event === event && selection.group === groupIndex && selection.index === index, () => editHook({ event, group: groupIndex, index }));
    }));
    if (!list.children.length) list.textContent = T("hooksEmpty");
    const files = $("hookFileList"); files.replaceChildren();
    fileRows.forEach(row => itemButton(files, row.name, openedFile?.name === row.name, () => editFile(row.name)));
    if (!files.children.length) files.textContent = T("hooksFilesEmpty");
    const chosen = $("hookPromptFile").value; $("hookPromptFile").replaceChildren();
    const placeholder = document.createElement("option"); placeholder.value = ""; placeholder.textContent = T("hooksSelectFile"); $("hookPromptFile").appendChild(placeholder);
    fileRows.filter(row => row.name.toLowerCase().endsWith(".md")).forEach(row => { const option = document.createElement("option"); option.value = `hooks/${row.name}`; option.textContent = row.name; $("hookPromptFile").appendChild(option); });
    if (chosen && !Array.from($("hookPromptFile").options).some(option => option.value === chosen)) { const option = document.createElement("option"); option.value = chosen; option.textContent = chosen; $("hookPromptFile").appendChild(option); }
    $("hookPromptFile").value = chosen;
    for (const event of ["TaskCompleted", "Stop"]) $("hookEvent").querySelector(`option[value="${event}"]`).textContent = T(event === "Stop" ? "hooksStop" : "hooksTaskCompleted");
  }
  async function load(force = false) {
    if (loaded && !force) return;
    if (!await discard()) return;
    loaded = false; fileGeneration++; hookDirty = fileDirty = documentDirty = false;
    $("hookEditor").hidden = $("hookFileEditor").hidden = true; status(T("loadingPrompt"));
    try {
      const [config, files] = await Promise.all([request("/api/hooks"), request("/api/hooks/files")]);
      snapshot = config; fileRows = files.files; loaded = true; selection = undefined; openedFile = undefined;
      hookDirty = fileDirty = documentDirty = false;
      $("hookEditor").hidden = $("hookFileEditor").hidden = true; render(); status("");
    } catch (error) { status(error.message, true); }
  }
  function updateFields() {
    const prompt = $("hookEvent").value === "TaskCompleted", inline = $("hookPromptSource").value === "inline";
    $("hookAction").value = prompt ? "prompt" : "command";
    $("hookPromptFields").hidden = !prompt; $("hookCommandFields").hidden = prompt;
    $("hookMatcherField").hidden = ["TaskCompleted", "Stop", "UserPromptSubmit"].includes($("hookEvent").value);
    $("hookPromptFileField").hidden = inline; $("hookInlineField").hidden = !inline;
  }
  async function editHook(next) {
    if (!loaded || !await discard()) return;
    const hook = next ? snapshot.config.hooks[next.event][next.group].hooks[next.index] : { name: "", type: "prompt", enabled: false };
    selection = next; hookDirty = fileDirty = documentDirty = false;
    openedFile = undefined; fileGeneration++;
    $("hookEditor").hidden = false; $("hookFileEditor").hidden = true;
    $("hookName").value = hook.name || ""; $("hookEvent").value = next?.event || "TaskCompleted";
    $("hookEnabled").checked = hook.enabled !== false;
    $("hookMatcher").value = next ? snapshot.config.hooks[next.event][next.group].matcher || "" : "";
    $("hookCommand").value = hook.command || ""; $("hookTimeout").value = String(hook.timeout ?? 10);
    $("hookPromptSource").value = hook.prompt !== undefined ? "inline" : "file"; $("hookPrompt").value = hook.prompt || "";
    render();
    if (hook.promptFile && !Array.from($("hookPromptFile").options).some(option => option.value === hook.promptFile)) { const option = document.createElement("option"); option.value = hook.promptFile; option.textContent = hook.promptFile; $("hookPromptFile").appendChild(option); }
    $("hookPromptFile").value = hook.promptFile || "";
    $("deleteHook").disabled = !selection; updateFields(); $("hookName").focus();
  }
  async function persist(document) {
    snapshot = await request("/api/hooks/save", { config: document, baseHash: snapshot.hash });
    documentDirty = false; render(); status(T("hooksSaved"));
  }
  async function saveHook() {
    if (!loaded) return;
    const name = $("hookName").value.trim(); if (!name) throw new Error(T("hooksNameRequired"));
    const event = $("hookEvent").value, prompt = event === "TaskCompleted";
    const original = selection ? snapshot.config.hooks[selection.event][selection.group].hooks[selection.index] : {};
    const handler = { ...original, name, type: prompt ? "prompt" : "command", enabled: $("hookEnabled").checked };
    delete handler.command; delete handler.timeout; delete handler.prompt; delete handler.promptFile;
    if (prompt) {
      if ($("hookPromptSource").value === "inline") handler.prompt = $("hookPrompt").value;
      else { if (!$("hookPromptFile").value) throw new Error(T("hooksFileRequired")); handler.promptFile = $("hookPromptFile").value; }
    } else { handler.command = $("hookCommand").value; handler.timeout = Number($("hookTimeout").value); }
    const document = structuredClone(snapshot.config); document.hooks ||= {};
    if (selection && selection.event === event) {
      const group = document.hooks[event][selection.group];
      // A group's matcher applies to every handler. Split this handler if its matcher changes.
      if ((group.matcher || "") === $("hookMatcher").value.trim()) group.hooks[selection.index] = handler;
      else { group.hooks.splice(selection.index, 1); (document.hooks[event] ||= []).push({ matcher: $("hookMatcher").value.trim(), hooks: [handler] }); }
    } else {
      if (selection) document.hooks[selection.event][selection.group].hooks.splice(selection.index, 1);
      (document.hooks[event] ||= []).push({ ...(prompt || event === "Stop" || event === "UserPromptSubmit" ? {} : { matcher: $("hookMatcher").value.trim() }), hooks: [handler] });
    }
    await persist(document); hookDirty = false; selection = undefined; $("hookEditor").hidden = true;
  }
  async function editFile(name) {
    if (!loaded || !await discard()) return;
    const version = ++fileGeneration;
    $("hookEditor").hidden = $("hookFileEditor").hidden = true;
    const result = name ? await request(`/api/hooks/file?name=${encodeURIComponent(name)}`) : undefined;
    if (version !== fileGeneration) return;
    openedFile = result; selection = undefined; fileDirty = hookDirty = documentDirty = false;
    $("hookEditor").hidden = true; $("hookFileEditor").hidden = false;
    $("hookFilename").value = result?.name || ""; $("hookFilename").readOnly = Boolean(result);
    $("hookFileContent").value = result?.content || ""; $("hookFilePath").textContent = result?.path || `${snapshot.root}/hooks/`;
    $("deleteHookFile").disabled = !result; render(); $("hookFileContent").focus();
  }
  bind("refreshHooks", () => load(true)); bind("newHook", () => editHook()); bind("newHookFile", () => editFile()); bind("saveHook", saveHook);
  bind("saveHookSettings", async () => { if (!loaded) return; const document = structuredClone(snapshot.config); document.disableAllHooks = $("hooksDisableAll").checked; await persist(document); });
  bind("deleteHook", async () => {
    if (!selection || !await confirmDialog(T("hooksDelete"), T("hooksDeleteConfirm").replace("{name}", $("hookName").value), T("modalConfirm"))) return;
    const document = structuredClone(snapshot.config); document.hooks[selection.event][selection.group].hooks.splice(selection.index, 1);
    await persist(document); selection = undefined; hookDirty = false; $("hookEditor").hidden = true; render();
  });
  bind("saveHookFile", async () => {
    if (!loaded) return;
    openedFile = await request(openedFile ? "/api/hooks/file/save" : "/api/hooks/file/create", { name: $("hookFilename").value, content: $("hookFileContent").value, ...(openedFile ? { baseHash: openedFile.hash } : {}) });
    fileDirty = false; $("hookFilename").readOnly = true; $("hookFilePath").textContent = openedFile.path; $("deleteHookFile").disabled = false;
    fileRows = (await request("/api/hooks/files")).files; render(); status(T("hooksSaved"));
  });
  bind("deleteHookFile", async () => {
    if (!openedFile || !await confirmDialog(T("hooksDeleteFile"), T("hooksFileDeleteConfirm").replace("{name}", openedFile.name), T("modalConfirm"))) return;
    const result = await request("/api/hooks/file/delete", { name: openedFile.name, baseHash: openedFile.hash });
    fileRows = result.files; openedFile = undefined; fileDirty = false; $("hookFileEditor").hidden = true; render(); status(T("hooksDeleted"));
  });
  ["hookName", "hookEvent", "hookEnabled", "hookMatcher", "hookCommand", "hookTimeout", "hookPromptSource", "hookPromptFile", "hookPrompt"].forEach(id => $(id).addEventListener("input", () => { hookDirty = true; updateFields(); status(T("hooksUnsaved")); }));
  ["hookFilename", "hookFileContent"].forEach(id => $(id).addEventListener("input", () => { fileDirty = true; status(T("hooksUnsaved")); }));
  $("hooksDisableAll").addEventListener("change", () => { documentDirty = true; status(T("hooksUnsaved")); });
  window.addEventListener("beforeunload", event => { if (isDirty()) { event.preventDefault(); event.returnValue = ""; } });
  return { load, render };
}

export function hookScript() { return `const hookManager=(${hookClient.toString()})();function loadHooks(){return hookManager.load();}`; }
