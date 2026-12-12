(() => {
  const root = document.documentElement;
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  let pickedTheme;
  try {
    pickedTheme = localStorage.getItem('axum-site-theme');
  } catch {
    root.dataset.themeStorage = 'unavailable';
  }
  root.dataset.theme = pickedTheme === 'light' || pickedTheme === 'dark'
    ? pickedTheme : systemTheme.matches ? 'dark' : 'light';
  systemTheme.addEventListener('change', event => {
    if (pickedTheme === 'light' || pickedTheme === 'dark') return;
    root.dataset.theme = event.matches ? 'dark' : 'light';
    window.dispatchEvent(new Event('axum-theme-change'));
  });
  window.addEventListener('axum-theme-picked', () => {
    pickedTheme = root.dataset.theme;
  });
})();
