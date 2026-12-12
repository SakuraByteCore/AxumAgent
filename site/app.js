const root = document.documentElement;
const { t } = window.axumI18n;
const themeToggle = document.getElementById('theme-toggle');
const copyButton = document.getElementById('copy-install');
const copyStatus = document.getElementById('copy-status');
const queue = document.getElementById('task-queue');
const queueToggle = document.getElementById('queue-toggle');
const queueStatus = document.getElementById('queue-status');
let copyState = 'idle';
let movedTask;

function syncThemeButton() {
  const isDark = root.dataset.theme === 'dark';
  const label = t(isDark ? 'theme.light' : 'theme.dark');
  themeToggle.setAttribute('aria-label', label);
  themeToggle.title = root.dataset.themeStorage === 'unavailable'
    ? label + t('theme.unavailable') : label;
  document.querySelector('meta[name="theme-color"]').content = isDark ? '#26231f' : '#f2ebdd';
}

themeToggle.hidden = false;
window.addEventListener('axum-theme-change', syncThemeButton);
themeToggle.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  window.dispatchEvent(new Event('axum-theme-picked'));
  try {
    localStorage.setItem('axum-site-theme', root.dataset.theme);
  } catch {
    root.dataset.themeStorage = 'unavailable';
  }
  syncThemeButton();
});

const platforms = {
  desktop: { help: 'install.node', url: 'https://nodejs.org/en/download' },
  windows: { help: 'install.node', url: 'https://nodejs.org/en/download' },
  android: { help: 'install.termux', url: 'https://f-droid.org/packages/com.termux/' },
};

function syncPlatform() {
  const selected = document.querySelector('[data-platform][aria-selected="true"]');
  const platform = platforms[selected.dataset.platform];
  document.getElementById('install-panel').setAttribute('aria-labelledby', selected.id);
  document.getElementById('platform-guide').textContent = t(`install.${selected.dataset.platform}`);
  const help = document.getElementById('platform-help');
  help.textContent = t(platform.help);
  help.href = platform.url;
}

function syncCopyStatus() {
  copyStatus.textContent = copyState === 'idle' ? '' : t(`copy.${copyState}`);
  copyStatus.classList.toggle('is-error', copyState === 'error');
}

function selectTab(tab) {
  const tabs = tab.parentElement.querySelectorAll('[role="tab"]');
  for (const sibling of tabs) {
    const isSelected = sibling === tab;
    sibling.setAttribute('aria-selected', String(isSelected));
    sibling.tabIndex = isSelected ? 0 : -1;
    if (sibling.dataset.demo) {
      document.getElementById(sibling.getAttribute('aria-controls')).hidden = !isSelected;
    }
  }
  if (!tab.dataset.platform) return;
  copyState = 'idle';
  syncPlatform();
  syncCopyStatus();
}

for (const tablist of document.querySelectorAll('[data-tablist]')) {
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];
  for (const tab of tabs) tab.addEventListener('click', () => selectTab(tab));
  tablist.addEventListener('keydown', event => {
    const currentIndex = tabs.indexOf(document.activeElement);
    if (currentIndex < 0) return;
    let nextIndex;
    switch (event.key) {
      case 'ArrowRight': nextIndex = (currentIndex + 1) % tabs.length; break;
      case 'ArrowLeft': nextIndex = (currentIndex - 1 + tabs.length) % tabs.length; break;
      case 'Home': nextIndex = 0; break;
      case 'End': nextIndex = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    selectTab(tabs[nextIndex]);
    tabs[nextIndex].focus();
  });
}

copyButton.hidden = false;
copyButton.addEventListener('click', async () => {
  const command = document.getElementById('install-command');
  copyButton.disabled = true;
  copyButton.setAttribute('aria-busy', 'true');
  try {
    await navigator.clipboard.writeText(command.textContent);
    copyState = 'success';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(command);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    copyState = 'error';
  } finally {
    syncCopyStatus();
    copyButton.disabled = false;
    copyButton.removeAttribute('aria-busy');
  }
});

function syncQueue() {
  const isPaused = queueToggle.getAttribute('aria-pressed') === 'true';
  [...queue.children].forEach((task, index, tasks) => {
    task.querySelector('.task-number').textContent = String(index + 1).padStart(2, '0');
    task.querySelector('.task-status').textContent = t(isPaused ? 'queue.paused' : 'queue.pending');
    const button = task.querySelector('button');
    button.disabled = isPaused || index === tasks.length - 1;
    button.title = t('queue.move');
    button.setAttribute('aria-label', t('queue.moveLabel', { task: t(`task.${task.dataset.task}`) }));
  });
  queueToggle.textContent = t(isPaused ? 'queue.resume' : 'queue.pause');
  queueStatus.textContent = isPaused ? t('queue.pausedNote')
    : movedTask ? t('queue.moved', { task: t(`task.${movedTask}`) }) : t('queue.note');
}

queueToggle.addEventListener('click', () => {
  const isPaused = queueToggle.getAttribute('aria-pressed') !== 'true';
  queueToggle.setAttribute('aria-pressed', String(isPaused));
  movedTask = undefined;
  syncQueue();
});
for (const button of queue.querySelectorAll('.move-task')) {
  button.addEventListener('click', () => {
    const task = button.closest('li');
    queue.append(task);
    movedTask = task.dataset.task;
    syncQueue();
    queue.querySelector('button:not(:disabled)').focus({ preventScroll: true });
  });
}

function syncLocale() {
  syncThemeButton();
  syncPlatform();
  syncCopyStatus();
  syncQueue();
  const copyLabel = t('install.copy');
  copyButton.title = copyLabel;
  copyButton.setAttribute('aria-label', copyLabel);
}

window.addEventListener('axum-language-change', syncLocale);
syncLocale();
