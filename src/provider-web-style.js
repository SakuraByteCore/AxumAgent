export const providerWebStyles = `
@font-face {
  font-family: Geist;
  src: url('/assets/geist-sans.woff2') format('woff2');
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
}
:root {
  color-scheme: light;
  --bg: #fff;
  --text: #181818;
  --muted: #6a6a6a;
  --surface: #f5f5f5;
  --hover: #ebebeb;
  --outline: #d0d0d0;
  --accent: #39566c;
  --on-accent: #fff;
  --err: var(--text);
  --ok: var(--text);
  --sans: Geist, "Microsoft YaHei", "Yu Gothic", system-ui, sans-serif;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #181818;
  --text: #f5f5f5;
  --muted: #adadad;
  --surface: #242424;
  --hover: #303030;
  --outline: #525252;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #181818;
    --text: #f5f5f5;
    --muted: #adadad;
    --surface: #242424;
    --hover: #303030;
    --outline: #525252;
  }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; background: var(--bg); color: var(--text); font: 400 16px/24px var(--sans); }
h1, h2, h3, p, pre { margin: 0; }
h1, h2, h3 { font: 600 18px/24px var(--sans); overflow-wrap: anywhere; }
button, input, select, textarea, code { font: inherit; color: inherit; }
button, a, summary { touch-action: manipulation; }
button { cursor: pointer; overflow-wrap: anywhere; }
button:disabled { cursor: not-allowed; opacity: .45; }
button, input, select, textarea, summary { transition: background-color 140ms, color 140ms, opacity 140ms; }
:focus-visible { outline: 2px solid var(--text); outline-offset: 4px; }
p, .hint { color: var(--muted); overflow-wrap: anywhere; }
.icon { display: inline-grid; place-items: center; width: 24px; height: 24px; flex: none; pointer-events: none; }
.icon .reicon { display: block; width: 18px; height: 18px; }
.icon .reicon [stroke-width] { vector-effect: non-scaling-stroke; }

.shell { display: grid; grid-template-columns: 256px minmax(0, 1fr); min-height: 100dvh; }
.sidebar { position: sticky; top: 0; height: 100dvh; overflow: auto; display: flex; flex-direction: column; gap: 40px; padding: 40px 24px; background: var(--surface); }
.brand { display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 0 12px; color: var(--text); text-decoration: none; }
.brand-name { font: 700 18px/24px var(--sans); }
.tabs { display: flex; flex-direction: column; gap: 4px; }
.tab { display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 8px 12px; border: 0; border-radius: 12px; background: transparent; color: var(--muted); text-align: start; font-size: 14px; }
.tab.active { background: var(--hover); color: var(--text); font-weight: 600; }
.sidebar-footer { margin-top: auto; }
.sidebar-controls { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sidebar-controls select { min-width: 0; min-height: 44px; padding: 0 4px; border: 0; border-radius: 8px; background: transparent; font-size: 14px; }
.main { min-width: 0; grid-column: 2; grid-row: 1; }
.content { max-width: 1120px; min-width: 0; margin: 0 auto; padding: 52px 64px 80px; }
.page-heading { margin-bottom: 48px; }
.tab-panel.active { display: block; min-width: 0; }
.tab-panel > h2:first-child, .tab-panel > .sess-head > h2 { display: none; }
#settingsPanel > h2:first-child { display: block; }
.form-section + .form-section, .provider-list-wrap + .form-section { margin-top: 48px; }
.section-heading, .section-actions { margin-bottom: 16px; }
.section-actions, .action-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; }
.action-bar { margin-top: 24px; }
.connection-grid, .prompt-row, .provider-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 24px; }
.connection-grid .full { grid-column: 1 / -1; }
.field { display: grid; gap: 8px; margin: 16px 0; min-width: 0; }
.field label, .check-label { font-weight: 500; }
.check-label { display: flex; align-items: center; gap: 12px; min-height: 44px; }
.field input:not([type="checkbox"]):not([type="radio"]), .field select, .p-tokens input, .sess-search {
  min-width: 0; min-height: 48px; width: 100%; padding: 8px 12px;
  border: 0; border-radius: 12px; background: var(--surface); color: var(--text);
}
input::placeholder, textarea::placeholder { opacity: 1; color: var(--muted); }
input[type="checkbox"], input[type="radio"] { width: 20px; height: 20px; margin: 0; padding: 0; accent-color: var(--text); }
.row, .preset-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.combo, .secret-row { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 48px; gap: 8px; }
.btn, .more-actions, .hist-globalize, .eye, .combo-fetch, .preset-btn, .test-btn, .sess-refresh, .sess-back, .sess-copy, .sess-copy-all, .diff-toggle, .p-btn, .m-del, .sess-del, .sess-load-more button {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 44px; max-width: 100%; padding: 8px 12px; border: 0; border-radius: 12px;
  background: transparent; color: var(--text); font: 500 14px/20px var(--sans);
}
.btn.ok { background: var(--accent); color: var(--on-accent); padding-inline: 20px; }
.btn.secondary, .preset-btn, .test-btn, .sess-load-more button { background: var(--surface); }
.eye, .combo-fetch, .m-del, .more-actions { min-width: 44px; padding: 0; }
.modal-actions .danger { background: var(--accent); color: var(--on-accent); }
.hint, .status, .test-sum, .p-meta, .sess-meta, .sess-count, .sess-sel-count, .sess-detail-meta, .path-box, .msg-ts, .t-badge { font-size: 14px; line-height: 20px; color: var(--muted); }
.hint:empty, .test-sum:empty, .test-list:empty, .model-list:empty, .status:empty { display: none; }
.status { margin-top: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
.status.ok, .status.err { color: var(--text); }
.status.err { font-weight: 600; }
.combo-dropdown { position: absolute; inset: calc(100% + 8px) 0 auto; z-index: 20; max-height: 256px; overflow: auto; border-radius: 12px; background: var(--surface); outline: 1px solid var(--outline); padding: 4px; }
.combo-item { min-height: 44px; padding: 12px; border-radius: 8px; cursor: pointer; overflow-wrap: anywhere; }
.combo-item.active { background: var(--hover); }
.combo-nomatch, .combo-loading, .combo-error { padding: 12px; color: var(--muted); }
.combo-fetch.loading { font-size: 0; }
.combo-fetch.loading::after { content: ''; width: 16px; height: 16px; border: 2px solid var(--outline); border-top-color: var(--text); border-radius: 50%; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
mark { background: var(--hover); color: var(--text); font-weight: 600; }
.provider-list, .model-list, .test-list { display: grid; gap: 8px; }
.provider-item, .model-item, .test-item { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; padding: 8px 0; }
.provider-item { cursor: pointer; border-radius: 12px; }
.p-id { font-weight: 600; overflow-wrap: anywhere; }
.p-meta, .m-id, .t-name { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.p-actions, .history-actions, .p-tokens { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.p-tokens, .token-label { display: flex; align-items: center; gap: 8px; }
.history-actions { justify-content: flex-end; }
.history-actions .sess-del { position: static; }
.more-actions { display: none; }
.provider-item > .more-actions { margin-inline-start: auto; }
.model-item > :is(.m-del,.more-actions) { grid-column: -2; grid-row: 1; }
.sess-item > .more-actions { position: absolute; top: 12px; right: 0; }
.model-item { display: grid; grid-template-columns: 20px minmax(0, 1fr) minmax(0, 168px) 44px; }
.m-context { grid-column: 2 / -1; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 14px; color: var(--muted); }
.field .m-context input[data-context], .p-tokens input { width: 128px; max-width: 100%; }
.test-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.test-list { max-height: 320px; overflow: auto; }
.t-badge.err { color: var(--text); font-weight: 600; }
.prompt-editor, .readonly-viewer, .diff-viewer { width: 100%; min-width: 0; max-height: 640px; padding: 20px; border: 0; border-radius: 12px; background: var(--surface); color: var(--text); font: 400 14px/24px var(--sans); overflow: auto; tab-size: 4; }
.prompt-editor { min-height: 320px; resize: vertical; }
.readonly-viewer { min-height: 240px; white-space: pre; }
.readonly-viewer.empty { color: var(--muted); }
.path-box { margin: 12px 0; overflow-wrap: anywhere; }
.diff-viewer { max-height: 400px; margin-top: 24px; white-space: pre; }
.diff-viewer:empty { display: none; }
.diff-viewer pre { font: inherit; }
.diff-add, .diff-del, .diff-hunk, .diff-meta { font-weight: 600; }
#exportSessionsHint, [data-i18n="backupExportWarning"] { margin-top: 8px; }

.sess-head { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.sess-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sess-toolbar .sess-search { flex: 1 0 224px; max-width: 100%; }
.sess-count { margin-inline-start: auto; }
#sessionsTree, #histTree, #sessionsDetail { margin-top: 24px; }
.sess-project { padding: 24px 0 8px; color: var(--muted); font: 500 14px/20px var(--sans); overflow-wrap: anywhere; }
.hist-proj-toggle { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 44px; padding: 0; border: 0; background: transparent; color: inherit; text-align: start; }
.sess-item { position: relative; min-height: 88px; padding: 16px 96px 16px 40px; border-radius: 12px; cursor: pointer; }
.sess-item.selected { background: var(--surface); }
.sess-item:has(.history-actions) { padding-inline-end: 48px; }
.sess-summary { font-weight: 500; white-space: pre-wrap; overflow-wrap: anywhere; }
.sess-meta { margin-top: 4px; overflow-wrap: anywhere; }
.sess-check { position: absolute; left: 8px; top: 20px; }
.sess-del { position: absolute; top: 12px; right: 0; }
.empty-state { padding: 48px 0; color: var(--muted); }
.sess-detail-head, .msg-head { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 12px; }
.sess-copy, .sess-copy-all { margin-inline-start: auto; }
.sess-msg { padding: 24px 0; }
.role { font-size: 14px; font-weight: 600; }
.msg-text, .sess-thinking > div, .sess-tool > div { white-space: pre-wrap; overflow-wrap: anywhere; }
.sess-thinking, .sess-tool { margin: 12px 0; }
.sess-thinking summary, .sess-tool summary { min-height: 44px; padding: 8px 0; color: var(--muted); cursor: pointer; }
.sess-thinking > div, .sess-tool > div { padding: 4px 0 12px; font-size: 14px; }
.sess-load-more { display: flex; justify-content: center; margin: 24px 0; }
.modal-overlay { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; padding: 20px; background: rgb(0 0 0 / 36%); }
.modal-card { width: min(448px, 100%); max-height: 100%; overflow: auto; padding: 28px; border-radius: 24px; background: var(--bg); }
.modal-icon, .modal-title { margin-bottom: 12px; }
.modal-body { overflow-wrap: anywhere; }
.modal-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 24px; }

@media (hover: hover) and (pointer: fine) {
  button:not(:disabled, .ok, #modalConfirm):hover, .provider-item:hover, .sess-item:hover, .combo-item:hover { background: var(--hover); }
  :is(.btn.ok, #modalConfirm):not(:disabled):hover { filter: brightness(.92); }
  :is(.provider-item, .model-item, .secret-row, .sess-item, .sess-msg, .sess-detail-head) .secondary-action { opacity: 0; pointer-events: none; }
  :is(.provider-item, .model-item, .secret-row, .sess-item, .sess-msg, .sess-detail-head):is(:hover, :focus-within) .secondary-action { opacity: 1; pointer-events: auto; }
}
@media (max-width: 1040px) {
  .shell { grid-template-columns: 224px minmax(0, 1fr); }
  .content { padding-inline: 32px; }
  .p-actions { flex-basis: 100%; }
}
@media (max-width: 760px) {
  .shell { display: block; }
  .sidebar { position: relative; height: auto; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 196px); align-items: center; gap: 12px; padding: 16px 16px 4px; }
  .brand { padding: 0 4px; }
  .sidebar-nav { grid-area: 2 / 1 / 3 / -1; min-width: 0; }
  .sidebar-footer { grid-area: 1 / 2; margin: 0; }
  .tabs { flex-direction: row; overflow: auto; padding: 4px 4px 8px; scrollbar-width: thin; }
  .tab { flex: none; gap: 8px; }
  .content { padding: 32px 20px 48px; }
  .page-heading { margin-bottom: 32px; }
  .form-section + .form-section, .provider-list-wrap + .form-section { margin-top: 40px; }
  .connection-grid, .prompt-row, .provider-row { grid-template-columns: minmax(0, 1fr); }
  .sess-toolbar .sess-search { flex-basis: 100%; }
  .sess-head { justify-content: flex-start; }
  .p-meta { flex-basis: 100%; }
  .model-item { grid-template-columns: 20px minmax(0, 1fr) 44px; gap: 8px 12px; }
  .model-item select { grid-area: 2 / 2 / 3 / -1; }
  .m-context { grid-column: 2 / -1; }
  .sess-count { margin-inline-start: 0; }
}
@media (hover: none), (pointer: coarse) {
  .more-actions { display: inline-flex; }
  .secret-row:not(:focus-within) .eye { opacity: 0; pointer-events: none; }
  :is(.provider-item, .model-item, .sess-item, .msg-head, .sess-detail-head) .secondary-action { display: none; }
  :is(.provider-item, .model-item, .sess-item, .msg-head, .sess-detail-head):has(> .more-actions[aria-expanded="true"]) > .secondary-action { display: inline-flex; }
  .model-item:has(> .more-actions[aria-expanded="true"]) > .m-del { grid-area: auto / 2 / auto / -1; justify-self: end; }
  .sess-item:has(> .more-actions[aria-expanded="true"]) > .sess-del { position: static; margin-top: 8px; }
}
@media (pointer: coarse) {
  .sidebar-controls select { font-size: 16px; }
  .sess-check { width: 24px; height: 24px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
}
.hook-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 48px; margin-top: 32px; }
.hook-grid > section { min-width: 0; }
.hook-list { display: grid; gap: 4px; margin-bottom: 24px; }
.hook-item { display: block; width: 100%; min-height: 44px; padding: 12px; text-align: start; border: 0; background: var(--surface); border-radius: 8px; overflow-wrap: anywhere; }
.hook-item:hover, .hook-item[aria-pressed="true"] { background: var(--hover); }
.hook-grid textarea { width: 100%; min-width: 0; resize: vertical; padding: 12px; border: 0; border-radius: 8px; background: var(--surface); }
#hooksPanel .path-box { user-select: text; cursor: text; overflow-wrap: anywhere; }
@media (max-width: 900px) { .hook-grid { grid-template-columns: minmax(0, 1fr); gap: 40px; } }
`;
