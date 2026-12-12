import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';

const sourceDirectory = new URL('./', import.meta.url);
export const outputDirectory = new URL('../.artifacts/site-pages/', import.meta.url);
const DATA_TIMEOUT_MS = 1000;
const ASSET_HASH_LENGTH = 12;
const BROWSER_ASSETS = ['styles.css', 'app.js', 'theme.js', 'i18n.js'];
const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const serializeJson = value => JSON.stringify(value).replaceAll('<', '\\u003c');

// Read the existing pure data tables, without running the browser module or duplicating translations.
function readTable(source, name) {
  const expression = new RegExp(`^  const ${name} = (\\{[\\s\\S]*?^  \\});`, 'm');
  const match = source.match(expression);
  if (!match) throw new Error(`Cannot locate ${name} table in site/i18n.js`);
  return runInNewContext(`(${match[1]})`, Object.create(null), {
    timeout: DATA_TIMEOUT_MS, contextCodeGeneration: { strings: false, wasm: false },
  });
}

function setAttribute(tag, name, value) {
  return tag.replace(new RegExp(`(\\s)${name}="[^"]*"`), (_, spacing) => `${spacing}${name}="${escapeHtml(value)}"`);
}

function setTextById(html, id, value) {
  const expression = new RegExp(`(<[^>]+\\bid="${id}"[^>]*>)[\\s\\S]*?(</[a-z][\\w:-]*>)`, 'i');
  return html.replace(expression, (_, opening, closing) => opening + escapeHtml(value) + closing);
}

export async function buildSite() {
  const [template, browserSource] = await Promise.all([
    readFile(new URL('index.html', sourceDirectory), 'utf8'),
    readFile(new URL('i18n.js', sourceDirectory), 'utf8'),
  ]);
  const assetVersions = Object.fromEntries(await Promise.all(BROWSER_ASSETS.map(async file => [
    file, createHash('sha256').update(await readFile(new URL(file, sourceDirectory))).digest('hex').slice(0, ASSET_HASH_LENGTH),
  ])));
  const messages = readTable(browserSource, 'messages');
  const documents = readTable(browserSource, 'documents');
  const languages = Object.keys(documents);
  const siteUrl = template.match(/<link rel="canonical" href="([^"]+)"/)[1];
  const variants = [{ language: 'x-default', url: siteUrl },
    ...languages.map(language => ({ language, url: new URL(`${language}/`, siteUrl).href }))];
  for (const [key, translations] of Object.entries(messages)) {
    for (const language of languages) {
      if (typeof translations[language] !== 'string') throw new Error(`Missing ${language} translation: ${key}`);
    }
  }
  const translate = (key, language, replacements = {}) => {
    if (!messages[key]) throw new Error(`Missing translation key: ${key}`);
    let translated = messages[key][language];
    for (const [name, value] of Object.entries(replacements)) translated = translated.replaceAll(`{${name}}`, value);
    return translated;
  };

  function renderPage(language, url, isStatic) {
    const text = (key, replacements) => translate(key, language, replacements);
    let html = template.replace(/<html lang="[^"]+">/, `<html lang="${language}"${isStatic ? ` data-page-language="${language}"` : ''}>`);
    html = html.replace(/<([a-z][\w:-]*)\b([^>]*)>([^<]*)(<\/\1>)/gi, (whole, tag, attributes) => {
      const key = attributes.match(/\bdata-i18n="([^"]+)"/)?.[1];
      return key ? `<${tag}${attributes}>${escapeHtml(text(key))}</${tag}>` : whole;
    });
    html = html.replace(/<[a-z][\w:-]*\b[^>]*>/gi, tag => {
      for (const attribute of ['aria-label', 'alt', 'title', 'content']) {
        const key = tag.match(new RegExp(`\\bdata-i18n-${attribute}="([^"]+)"`))?.[1];
        if (key) tag = setAttribute(tag, attribute, text(key));
      }
      const section = tag.match(/\bdata-doc-link="([^"]+)"/)?.[1];
      if (section) {
        const document = documents[language];
        const anchor = section === 'readme' ? '' : `#${document[section]}`;
        tag = setAttribute(tag, 'href', `https://github.com/SakuraByteCore/AxumAgent/blob/main/${document.file}${anchor}`);
      }
      if (tag.includes('hreflang="')) {
        const languageCode = tag.match(/hreflang="([^"]+)"/)[1];
        tag = setAttribute(tag, 'href', variants.find(variant => variant.language === languageCode).url);
      }
      for (const [marker, attribute, value] of [
        ['rel="canonical"', 'href', url],
        ['rel="sitemap"', 'href', new URL('sitemap.xml', siteUrl).href],
        ['property="og:url"', 'content', url],
        ['property="og:locale"', 'content', documents[language].og],
        ['property="og:image"', 'content', new URL('assets/social-card.png', siteUrl).href],
        ['name="twitter:image"', 'content', new URL('assets/social-card.png', siteUrl).href],
      ]) {
        if (tag.includes(marker)) tag = setAttribute(tag, attribute, value);
      }
      return tag;
    });
    for (const [id, key] of [['platform-guide', 'install.desktop'], ['platform-help', 'install.node'],
      ['queue-toggle', 'queue.pause'], ['queue-status', 'queue.note']]) html = setTextById(html, id, text(key));
    html = html.replace(/<li\b([^>]*data-task="([^"]+)"[^>]*)>([\s\S]*?)<\/li>/g, (_, attributes, task, contents) => {
      contents = contents.replace(/(<span class="task-status">)[^<]*/, `$1${escapeHtml(text('queue.pending'))}`);
      contents = contents.replace(/<button\b[^>]*>/, tag => setAttribute(setAttribute(tag, 'title', text('queue.move')),
        'aria-label', text('queue.moveLabel', { task: text(`task.${task}`) })));
      return `<li${attributes}>${contents}</li>`;
    });
    for (const [id, key] of [['theme-toggle', 'theme.dark'], ['copy-install', 'install.copy']]) {
      html = html.replace(new RegExp(`<button\\b[^>]*id="${id}"[^>]*>`), tag =>
        setAttribute(setAttribute(tag, 'title', text(key)), 'aria-label', text(key)));
    }
    html = html.replace(/(<script id="site-structured-data" type="application\/ld\+json">)[\s\S]*?(<\/script>)/,
      (_, opening, closing) => {
        const schema = JSON.parse(template.match(/<script id="site-structured-data" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
        const website = schema['@graph'].find(node => node['@type'] === 'WebSite');
        website['@id'] = siteUrl + '#website'; website.url = siteUrl;
        const page = schema['@graph'].find(node => node['@type'] === 'WebPage');
        page['@id'] = url + '#webpage'; page.url = url; page.name = text('meta.title');
        page.description = text('meta.description'); page.inLanguage = language;
        page.isPartOf['@id'] = siteUrl + '#website'; page.about['@id'] = siteUrl + '#software';
        const software = schema['@graph'].find(node => node['@type'] === 'SoftwareSourceCode');
        software['@id'] = siteUrl + '#software'; software.description = text('meta.description');
        return opening + serializeJson(schema) + closing;
      });
    html = html.replace(/\b(src|href)="\.\/(styles\.css|app\.js|theme\.js|i18n\.js)"/g, (_, attribute, file) =>
      `${attribute}="./${file}?v=${assetVersions[file]}"`);
    if (isStatic) html = html.replace(/\b(src|href)="\.\//g, '$1="../');
    return html;
  }

  await mkdir(outputDirectory, { recursive: true });
  await writeFile(new URL('index.html', outputDirectory), renderPage('zh-CN', siteUrl, false));
  for (const language of languages) {
    const directory = new URL(`${language}/`, outputDirectory);
    await mkdir(directory, { recursive: true });
    await writeFile(new URL('index.html', directory), renderPage(language, new URL(`${language}/`, siteUrl).href, true));
  }
  await mkdir(new URL('assets/', outputDirectory), { recursive: true });
  for (const file of [...BROWSER_ASSETS, '.nojekyll', 'assets/mark.svg', 'assets/buddy.svg', 'assets/social-card.png']) {
    await copyFile(new URL(file, sourceDirectory), new URL(file, outputDirectory));
  }
  const alternateLinks = variants.map(variant =>
    `<xhtml:link rel="alternate" hreflang="${variant.language}" href="${escapeHtml(variant.url)}"/>`).join('');
  const urls = variants.map(variant => `<url><loc>${escapeHtml(variant.url)}</loc>${alternateLinks}</url>`).join('\n');
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`;
  await writeFile(new URL('sitemap.xml', outputDirectory), sitemap);
  await writeFile(new URL('robots.txt', outputDirectory), `User-agent: *\nAllow: ${new URL(siteUrl).pathname}\nSitemap: ${new URL('sitemap.xml', siteUrl).href}\n`);
  return { outputDirectory: fileURLToPath(outputDirectory), pages: variants.length, languages };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await buildSite()));
}
