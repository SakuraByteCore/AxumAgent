const root = document.documentElement;
const themeToggle = document.getElementById('theme-toggle');
const copyButton = document.getElementById('copy-install');
const copyStatus = document.getElementById('copy-status');
const queue = document.getElementById('task-queue');
const queueToggle = document.getElementById('queue-toggle');
const queueStatus = document.getElementById('queue-status');

function syncThemeButton() {
  const isDark = root.dataset.theme === 'dark';
  const label = isDark ? '切换到浅色主题' : '切换到深色主题';
  themeToggle.setAttribute('aria-label', label);
  themeToggle.title = root.dataset.themeStorage === 'unavailable'
    ? `${label}（当前浏览器不支持保存主题）` : label;
  document.querySelector('meta[name="theme-color"]').content = isDark ? '#26231f' : '#f2ebdd';
}

themeToggle.hidden = false;
syncThemeButton();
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
  desktop: {
    guide: '在终端中安装。需要 Node.js ≥ 22.19.0 和 npm ≥ 9。',
    help: '安装 Node.js ↗', url: 'https://nodejs.org/en/download',
  },
  windows: {
    guide: '在 PowerShell 中安装。需要 Node.js ≥ 22.19.0 和 npm ≥ 9。',
    help: '安装 Node.js ↗', url: 'https://nodejs.org/en/download',
  },
  android: {
    guide: '先安装 Termux，运行 pkg install nodejs，再复制下方命令。需要 Node.js ≥ 22.19.0。',
    help: '获取 Termux ↗', url: 'https://f-droid.org/packages/com.termux/',
  },
};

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
  const platform = platforms[tab.dataset.platform];
  document.getElementById('install-panel').setAttribute('aria-labelledby', tab.id);
  document.getElementById('platform-guide').textContent = platform.guide;
  const help = document.getElementById('platform-help');
  help.textContent = platform.help;
  help.href = platform.url;
  copyStatus.textContent = '';
  copyStatus.classList.remove('is-error');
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
    copyStatus.classList.remove('is-error');
    copyStatus.textContent = '已复制。到终端粘贴，即可安装。';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(command);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    copyStatus.classList.add('is-error');
    copyStatus.textContent = '浏览器未允许复制。已选中命令，请长按或按 Ctrl+C 复制。';
  } finally {
    copyButton.disabled = false;
    copyButton.removeAttribute('aria-busy');
  }
});

function syncQueue() {
  const isPaused = queueToggle.getAttribute('aria-pressed') === 'true';
  [...queue.children].forEach((task, index, tasks) => {
    task.querySelector('.task-number').textContent = String(index + 1).padStart(2, '0');
    task.querySelector('.task-status').textContent = isPaused ? '已暂停' : '待开始';
    task.querySelector('button').disabled = isPaused || index === tasks.length - 1;
  });
}

queueToggle.addEventListener('click', () => {
  const isPaused = queueToggle.getAttribute('aria-pressed') !== 'true';
  queueToggle.setAttribute('aria-pressed', String(isPaused));
  queueToggle.textContent = isPaused ? '继续演示' : '暂停演示';
  queueStatus.textContent = isPaused
    ? '演示已暂停。点击继续，即可调整任务顺序。'
    : '试试调整顺序。这只是演示，不会运行实际任务。';
  syncQueue();
});
for (const button of queue.querySelectorAll('.move-task')) {
  button.addEventListener('click', () => {
    const task = button.closest('li');
    queue.append(task);
    syncQueue();
    queueStatus.textContent = `已将「${task.children[1].textContent}」移到最后。`;
    queue.querySelector('button:not(:disabled)').focus({ preventScroll: true });
  });
}
syncQueue();
