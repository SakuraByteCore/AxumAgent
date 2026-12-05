import { registerHooks } from 'node:module';

const desktop = new URL('./pi-desktop-runtime.js', import.meta.url).href;

export function instrumentDesktopPi(pathname, source) {
  if (pathname.endsWith('/pi-coding-agent/dist/main.js')) {
    const anchor = 'if (startupBenchmark) {\n            await interactiveMode.init();';
    if (source.split(anchor).length !== 2) throw new Error('Axum Desktop: Pi interactive entry changed');
    return `import { mount } from ${JSON.stringify(desktop)};\n` +
      source.replace(anchor, `mount(interactiveMode);\n        ${anchor}`);
  }
  const screens = { 'tui-alt-screen': ['TuiAltScreen', 'previousScreen'], 'tui-main-screen': ['TuiMainScreen', 'previousLines'] };
  const screen = screens[pathname.match(/\/pi-tui\/dist\/(tui-(?:alt|main)-screen)\.js$/)?.[1]];
  if (!screen) return source;
  const [type, frame] = screen;
  if (!source.includes(`this.${frame} = `) || !source.includes('doRender() {')) {
    throw new Error(`Axum Desktop: ${type} frame hook changed`);
  }
  return source + `\nimport { frameRendered } from ${JSON.stringify(desktop)};\n` +
    `const renderDesktopFrame = ${type}.prototype.doRender;\n` +
    `${type}.prototype.doRender = function () {\n` +
    `  renderDesktopFrame.call(this);\n` +
    `  frameRendered(this, this.${frame});\n` +
    `};\n`;
}

if (process.connected) {
  // Pi reads these flags both when selecting its mode and before reading stdin.
  process.stdin.isTTY = true;
  process.stdout.isTTY = true;
  process.stdout.columns = 88;
  process.stdout.rows = 26;
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (result.format === 'commonjs') return { ...result, format: 'commonjs-sync' };
      if (result.format !== 'module' || !url.startsWith('file:')) return result;
      const pathname = new URL(url).pathname;
      if (!pathname.includes('/@earendil-works/')) return result;
      if (!/\/(?:pi-coding-agent\/dist\/main|pi-tui\/dist\/tui-(?:alt|main)-screen)\.js$/.test(pathname)) return result;
      return { ...result, source: instrumentDesktopPi(pathname, String(result.source)) };
    },
  });
}
