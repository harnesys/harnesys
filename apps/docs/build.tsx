// biome-ignore-all lint/style/noExcessiveLinesPerFile: static docs build pipeline lives in one script for simple CI invocation
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import hljs from 'highlight.js/lib/common';
import { type ComponentProps, createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

const APP_ROOT = resolve(import.meta.dir);
const REPO_ROOT = resolve(APP_ROOT, '../..');
const CONTENT_DIR = join(APP_ROOT, 'content');
const DIST_DIR = join(APP_ROOT, 'dist');
const WEBUI_STYLES = join(REPO_ROOT, 'apps/webui/src/styles');

interface Frontmatter {
  title?: string;
  description?: string;
  order?: number;
  hidden?: boolean;
}

interface DocPage {
  kind: 'page';
  title: string;
  description?: string;
  rel: string; // e.g. "agents" or "agents/graph" or "agents/graph/nodes"
  href: string;
  order: number;
  hidden: boolean;
  markdown: string;
  headings: Heading[];
  html?: string;
}

interface Heading {
  id: string;
  text: string;
  depth: number;
}

interface Section {
  kind: 'section';
  title: string;
  order: number;
  rel: string;
  href: string;
  index?: DocPage;
  items: NavEntry[];
}

type NavEntry = DocPage | Section;

interface Meta {
  title?: string;
  order?: number;
}

function parseArgs(argv: string[]) {
  const args = { serve: false, port: 4173, base: process.env.DOCS_BASE ?? '/' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--serve') {
      args.serve = true;
    }
    if (arg === '--port') {
      args.port = Number(argv[++i] ?? 4173);
    }
    if (arg === '--base') {
      args.base = argv[++i] ?? '/';
    }
  }
  if (!args.base.startsWith('/')) {
    args.base = `/${args.base}`;
  }
  if (!args.base.endsWith('/')) {
    args.base = `${args.base}/`;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const BASE = args.base;

function normalizeBase(href: string): string {
  if (href.startsWith(BASE)) {
    return href;
  }
  const out = href.startsWith('/') ? href.slice(1) : href;
  if (out === '') {
    return BASE;
  }
  // internal links are authored as root-relative site paths
  return `${BASE}${out}`;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: frontmatter parser handles scalar coercion in one pass
function parseFrontmatter(raw: string): { data: Frontmatter; body: string } {
  if (!raw.startsWith('---\n')) {
    return { data: {}, body: raw };
  }
  const end = raw.indexOf('\n---', 4);
  if (end === -1) {
    return { data: {}, body: raw };
  }
  const block = raw.slice(4, end);
  const body = raw.slice(end + 4).replace(/^\r?\n/, '');
  const data: Frontmatter = {};
  for (const line of block.split('\n')) {
    const match = /^([a-zA-Z]+):\s*(.*)$/.exec(line.trim());
    if (!match) {
      continue;
    }
    const [, key, rawValue = ''] = match;
    let value: string | number | boolean = rawValue.trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {}
    } else if (value === 'true' || value === 'false') {
      value = value === 'true';
    } else if (/^-?\d+$/.test(String(value))) {
      value = Number(value);
    }
    if (key === 'title') {
      data.title = String(value);
    }
    if (key === 'description') {
      data.description = String(value);
    }
    if (key === 'order') {
      data.order = Number(value);
    }
    if (key === 'hidden') {
      data.hidden = Boolean(value);
    }
  }
  return { data, body };
}

function readMeta(dir: string): Meta {
  const file = join(dir, '_meta.json');
  if (!existsSync(file)) {
    return {};
  }
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Meta;
  } catch {
    return {};
  }
}

function humanize(value: string): string {
  return value
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function pageHref(rel: string, isIndex: boolean): string {
  if (rel === '') {
    return BASE;
  }
  const path = isIndex ? rel : rel;
  return `${BASE}${path}/`;
}

function hrefForFile(
  relDir: string,
  slug: string,
): { rel: string; href: string; isIndex: boolean } {
  if (slug === 'index') {
    const rel = relDir;
    return { rel, href: pageHref(rel, true), isIndex: true };
  }
  const rel = relDir === '' ? slug : `${relDir}/${slug}`;
  return { rel, href: pageHref(rel, false), isIndex: false };
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: recursive content tree scan collects pages and nested sections
function scanDir(absDir: string, relDir: string): Section | null {
  const entries = readdirSync(absDir, { withFileTypes: true });
  const markdownFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort();
  const subDirs = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const items: NavEntry[] = [];
  let index: DocPage | undefined;

  for (const file of markdownFiles) {
    const slug = file.replace(/\.md$/, '');
    const raw = readFileSync(join(absDir, file), 'utf8');
    const { data, body } = parseFrontmatter(raw);
    const { rel, href, isIndex } = hrefForFile(relDir, slug);
    const page: DocPage = {
      kind: 'page',
      title: data.title ?? humanize(slug),
      description: data.description,
      rel,
      href,
      order: data.order ?? 1000,
      hidden: data.hidden ?? false,
      markdown: body,
      headings: [],
    };
    if (isIndex) {
      index = page;
    } else if (!page.hidden) {
      items.push(page);
    }
  }

  for (const dirName of subDirs) {
    const child = scanDir(join(absDir, dirName), relDir === '' ? dirName : `${relDir}/${dirName}`);
    if (child) {
      items.push(child);
    }
  }

  items.sort(compareNav);

  const meta = readMeta(absDir);
  if (relDir === '' && !meta.title) {
    // root has no section shell of its own
  }
  const title = meta.title ?? index?.title ?? humanize(relDir.split('/').pop() || 'docs');
  const order = meta.order ?? 1000;
  if (!index && items.length === 0) {
    return null;
  }
  return {
    kind: 'section',
    title,
    order,
    rel: relDir,
    href: index?.href ?? (relDir === '' ? BASE : `${BASE}${relDir}/`),
    index,
    items,
  };
}

function compareNav(a: NavEntry, b: NavEntry): number {
  const orderDiff = a.order - b.order;
  if (orderDiff !== 0) {
    return orderDiff;
  }
  return a.title.localeCompare(b.title);
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<\/?[^>]+>/g, '')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/[*_~]/g, '')
    .trim();
}

function createSlugger() {
  const seen = new Map<string, number>();
  return (text: string): string => {
    const base = slugify(text) || 'section';
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: heading extraction skips code fences and display math
function extractHeadings(markdown: string): Heading[] {
  const slug = createSlugger();
  const headings: Heading[] = [];
  let fence: string | null = null;
  let inMath = false;
  for (const line of markdown.split('\n')) {
    const fenceMatch = /^\s*(```+|~~~+)/.exec(line);
    if (fenceMatch) {
      if (fence === null) {
        fence = fenceMatch[1] ?? '```';
      } else if (line.trim().startsWith(fence)) {
        fence = null;
      }
      continue;
    }
    if (fence !== null) {
      continue;
    }
    if (line.trim() === '$$') {
      inMath = !inMath;
      continue;
    }
    if (inMath) {
      continue;
    }
    const match = /^(#{2,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) {
      continue;
    }
    const depth = match[1]?.length ?? 2;
    const text = stripInlineMarkdown(match[2] ?? '');
    if (!text) {
      continue;
    }
    headings.push({ id: slug(text), text, depth });
  }
  return headings;
}

function childrenToText(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(childrenToText).join('');
  }
  if (children && typeof children === 'object' && 'props' in children) {
    return childrenToText((children as { props?: { children?: ReactNode } }).props?.children);
  }
  return '';
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function highlightCode(text: string, lang: string | undefined): string {
  if (lang !== undefined && hljs.getLanguage(lang) !== undefined) {
    return hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
  }
  const detected = hljs.highlightAuto(text);
  if (detected.language !== undefined && detected.value.length > 0) {
    return detected.value;
  }
  return escapeHtml(text);
}

function rewriteHref(href: string | undefined): string | undefined {
  if (!href) {
    return href;
  }
  if (href.startsWith('#')) {
    return href;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    return href;
  }
  if (href.startsWith('/')) {
    return normalizeBase(href);
  }
  return href;
}

function renderMarkdown(markdown: string): { html: string; headings: Heading[] } {
  const headings = extractHeadings(markdown);
  const slug = createSlugger();
  const components = {
    h1: () => null,
    h2: ({ node: _node, children, ...props }: ComponentProps<'h2'> & { node?: unknown }) => {
      const text = childrenToText(children);
      const id = slug(text);
      return createElement('h2', { ...props, id }, children);
    },
    h3: ({ node: _node, children, ...props }: ComponentProps<'h3'> & { node?: unknown }) => {
      const text = childrenToText(children);
      const id = slug(text);
      return createElement('h3', { ...props, id }, children);
    },
    h4: ({ node: _node, children, ...props }: ComponentProps<'h4'> & { node?: unknown }) => {
      const text = childrenToText(children);
      const id = slug(text);
      return createElement('h4', { ...props, id }, children);
    },
    a: ({ node: _node, href, children, ...props }: ComponentProps<'a'> & { node?: unknown }) => {
      const resolved = rewriteHref(href);
      if (resolved && /^https?:\/\//i.test(resolved)) {
        return createElement(
          'a',
          { ...props, href: resolved, target: '_blank', rel: 'noreferrer noopener' },
          children,
        );
      }
      return createElement('a', { ...props, href: resolved }, children);
    },
    img: ({ node: _node, src, alt, ...props }: ComponentProps<'img'> & { node?: unknown }) =>
      createElement('img', { ...props, src: rewriteHref(src), alt }),
    code: ({
      node: _node,
      className,
      children,
      ...props
    }: ComponentProps<'code'> & { node?: unknown }) => {
      const text = String(children).replace(/\n$/, '');
      const lang = /language-([a-z0-9_+-]+)/i.exec(className ?? '')?.[1];
      if (lang === 'mermaid') {
        return createElement('div', {
          className: 'markdown-mermaid',
          'data-chart': text,
          dangerouslySetInnerHTML: { __html: escapeHtml(text) },
        });
      }
      if (lang === undefined && !text.includes('\n')) {
        return createElement('code', props, children);
      }
      return createElement(
        'div',
        { className: 'markdown-code group' },
        createElement(
          'button',
          {
            type: 'button',
            className: 'markdown-copy',
            'data-copy-code': '',
            title: 'Copy',
            'aria-label': 'Copy code',
          },
          createElement('span', { 'data-copy-idle': '' }, 'Copy'),
          createElement('span', { 'data-copy-done': '' }, 'Copied'),
        ),
        createElement(
          'pre',
          null,
          createElement('code', {
            className: 'hljs font-mono text-[12px] leading-[1.45]',
            dangerouslySetInnerHTML: { __html: highlightCode(text, lang) },
          }),
        ),
      );
    },
    pre: ({ node: _node, children }: ComponentProps<'pre'> & { node?: unknown }) =>
      createElement(Fragment, null, children),
    table: ({ node: _node, children, ...props }: ComponentProps<'table'> & { node?: unknown }) =>
      createElement(
        'div',
        { className: 'markdown-table-wrap' },
        createElement('table', props, children),
      ),
  };

  const tree = createElement(
    ReactMarkdown,
    {
      remarkPlugins: [remarkGfm, remarkMath],
      rehypePlugins: [rehypeKatex],
      components: components as never,
    },
    markdown,
  );
  const html = renderToStaticMarkup(tree);
  return { html, headings };
}

function collectPages(section: Section, out: DocPage[] = []): DocPage[] {
  if (section.index) {
    out.push(section.index);
  }
  for (const item of section.items) {
    if (item.kind === 'page') {
      out.push(item);
    }
  }
  for (const item of section.items) {
    if (item.kind === 'section') {
      collectPages(item, out);
    }
  }
  return out;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: sidebar recursion renders pages and nested groups
function renderNav(section: Section, current: DocPage | undefined, _depth = 0): string {
  const parts: string[] = [];
  for (const item of section.items) {
    if (item.kind === 'page') {
      const active = current === item ? ' nav-active' : '';
      parts.push(
        `<a class="nav-link${active}" href="${item.href}"${current === item ? ' aria-current="page"' : ''}>${escapeHtml(item.title)}</a>`,
      );
    } else {
      const childHasCurrent =
        current !== undefined && (current === item.index || current.href.startsWith(item.href));
      const indexLink = item.index
        ? `<a class="nav-link${current === item.index ? ' nav-active' : ''}" href="${item.index.href}"${current === item.index ? ' aria-current="page"' : ''}>${escapeHtml(item.index.title)}</a>`
        : '';
      const links = renderNav(item, current);
      parts.push(
        `<details class="nav-group"${childHasCurrent ? ' open' : ''}><summary>${escapeHtml(item.title)}</summary><div class="nav-group-links">${indexLink}${links}</div></details>`,
      );
    }
  }
  return parts.join('');
}

function renderSidebar(root: Section, current: DocPage): string {
  const sections = root.items.filter((item): item is Section => item.kind === 'section');
  return sections
    .map((section) => {
      const hasCurrent =
        current.href.startsWith(`${BASE}${section.rel}/`) ||
        (section.rel === '' && current === root.index);
      const indexLink = section.index
        ? `<a class="nav-section-title${current === section.index ? ' nav-active' : ''}" href="${section.index.href}">${escapeHtml(section.title)}</a>`
        : `<div class="nav-section-title">${escapeHtml(section.title)}</div>`;
      const links = renderNav(section, current, 1);
      return `<section class="nav-section${hasCurrent ? ' is-current' : ''}">${indexLink}${section.index ? '' : ''}<div class="nav-links">${links}</div></section>`;
    })
    .join('');
}

function renderToc(headings: Heading[]): string {
  const toc = headings.filter((heading) => heading.depth === 2 || heading.depth === 3);
  if (toc.length === 0) {
    return '';
  }
  const items = toc
    .map(
      (heading) =>
        `<a class="toc-link toc-depth-${heading.depth}" href="#${heading.id}">${escapeHtml(heading.text)}</a>`,
    )
    .join('');
  return `<aside class="toc" aria-label="On this page"><div class="toc-title">On this page</div><nav class="toc-links">${items}</nav></aside>`;
}

function renderBreadcrumb(sectionPath: string[], page: DocPage): string {
  if (sectionPath.length === 0) {
    return '';
  }
  const parts = [`<a href="${BASE}">Docs</a>`];
  for (const segment of sectionPath) {
    parts.push(`<span>${escapeHtml(segment)}</span>`);
  }
  if (sectionPath.length > 0) {
    parts.push(`<span class="crumb-current">${escapeHtml(page.title)}</span>`);
  }
  return `<nav class="breadcrumb" aria-label="Breadcrumb">${parts.join('<span class="crumb-sep">/</span>')}</nav>`;
}

function sectionPathFor(section: Section, target: DocPage, trail: string[] = []): string[] | null {
  if (section.index === target) {
    if (trail.length > 0) {
      return [...trail, section.title];
    }
    return section.rel === '' ? [] : [section.title];
  }
  for (const item of section.items) {
    if (item.kind === 'page' && item === target) {
      return [...trail, section.title];
    }
    if (item.kind === 'section') {
      const found = sectionPathFor(item, target, [...trail, section.title]);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

function dropFirstHeading(markdown: string): string {
  // The page title comes from frontmatter; drop the leading H1 to avoid repeating it.
  return markdown.replace(/^\s*#\s+.+\n?/, '');
}

const scannedRoot = scanDir(CONTENT_DIR, '');
if (!scannedRoot) {
  throw new Error('No content found');
}
const root: Section = scannedRoot;
const pages = collectPages(root);

for (const page of pages) {
  const markdown = dropFirstHeading(page.markdown);
  const rendered = renderMarkdown(markdown);
  page.html = rendered.html;
  page.headings = rendered.headings;
}

const allPages = pages.filter((page) => !page.hidden);
const pageIndex = new Map(allPages.map((page, index) => [page, index]));

function renderPage(page: DocPage): string {
  const index = pageIndex.get(page) ?? 0;
  const prev = index > 0 ? allPages[index - 1] : undefined;
  const next = index < allPages.length - 1 ? allPages[index + 1] : undefined;
  const trail = sectionPathFor(root, page) ?? [];
  const title =
    page.title === 'Harnesys documentation' ? 'Harnesys Docs' : `${page.title} · Harnesys Docs`;
  const description = page.description ?? 'Harnesys documentation';
  const pager = `<nav class="pager" aria-label="Pagination">
    ${prev ? `<a class="pager-card pager-prev" href="${prev.href}"><span class="pager-label">Previous</span><span class="pager-title">${escapeHtml(prev.title)}</span></a>` : '<span></span>'}
    ${next ? `<a class="pager-card pager-next" href="${next.href}"><span class="pager-label">Next</span><span class="pager-title">${escapeHtml(next.title)}</span></a>` : '<span></span>'}
  </nav>`;

  return `<!doctype html>
<html lang="en" class="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="icon" type="image/svg+xml" href="${BASE}assets/favicon.svg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&family=Schibsted+Grotesk:wght@500;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="${BASE}assets/katex/katex.min.css">
  <link rel="stylesheet" href="${BASE}assets/docs.css">
  <script>
    (function(){try{var t=localStorage.getItem('harnesys-docs-theme');if(t==='light'){document.documentElement.classList.remove('dark');}else{document.documentElement.classList.add('dark');}}catch(e){}})();
  </script>
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="top">
    <div class="top-in">
      <a class="brand" href="${BASE}"><img class="brand-mark" src="${BASE}assets/icon.svg" alt="" width="24" height="24"><span>Harnesys</span><span class="brand-badge">Docs</span></a>
      <div class="top-actions">
        <a class="top-link" href="${BASE}">Documentation</a>
        <a class="top-link" href="https://github.com/harnesys/harnesys">GitHub</a>
        <button type="button" class="theme-toggle" id="theme-toggle" aria-label="Toggle color theme" title="Toggle color theme">
          <span class="theme-icon-light">☀</span><span class="theme-icon-dark">☾</span>
        </button>
        <button type="button" class="menu-toggle" id="menu-toggle" aria-label="Toggle navigation" title="Toggle navigation">☰</button>
      </div>
    </div>
  </header>
  <div class="shell">
    <div class="nav-backdrop" id="nav-backdrop"></div>
    <aside class="sidebar" id="sidebar" aria-label="Documentation navigation">
      <nav class="nav">${renderSidebar(root, page)}</nav>
    </aside>
    <main class="main" id="main">
      <article class="article">
        ${renderBreadcrumb(trail, page)}
        <header class="article-head">
          <h1>${escapeHtml(page.title)}</h1>
          ${page.description ? `<p class="article-desc">${escapeHtml(page.description)}</p>` : ''}
        </header>
        <div class="markdown">${page.html ?? ''}</div>
        ${pager}
      </article>
      ${renderToc(page.headings)}
    </main>
  </div>
  <script type="module" src="${BASE}assets/docs.js"></script>
</body>
</html>`;
}

// ---- styles & assets -------------------------------------------------------

function extractCssBlock(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) {
    return '';
  }
  let depth = 0;
  for (let i = start; i < css.length; i += 1) {
    if (css[i] === '{') {
      depth += 1;
    }
    if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return css.slice(start, i + 1);
      }
    }
  }
  return '';
}

function writeCss() {
  mkdirSync(join(DIST_DIR, 'assets'), { recursive: true });
  const themeCss = readFileSync(join(WEBUI_STYLES, 'theme.css'), 'utf8');
  const tokens = [extractCssBlock(themeCss, ':root'), extractCssBlock(themeCss, '.dark')]
    .filter(Boolean)
    .join('\n');
  const markdownCss = readFileSync(join(WEBUI_STYLES, 'markdown.css'), 'utf8');
  const syntaxCss = readFileSync(join(WEBUI_STYLES, 'syntax.css'), 'utf8');
  const layoutCss = ['docs.css', 'docs-content.css', 'docs-responsive.css']
    .map((file) => readFileSync(join(APP_ROOT, 'src/styles', file), 'utf8'))
    .join('\n');
  const fontCss = `
:root {
  --font-sans: "IBM Plex Sans", system-ui, sans-serif;
  --font-heading: "Schibsted Grotesk", "IBM Plex Sans", sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, monospace;
}
`;
  const css = [fontCss, tokens, layoutCss, markdownCss, syntaxCss].join('\n');
  writeFileSync(join(DIST_DIR, 'assets/docs.css'), css);
}

function copyAssets() {
  const assetsDir = join(DIST_DIR, 'assets');
  mkdirSync(assetsDir, { recursive: true });
  // favicon + brand mark
  cpSync(join(APP_ROOT, 'assets/icon.svg'), join(assetsDir, 'icon.svg'));
  cpSync(join(APP_ROOT, 'assets/favicon.svg'), join(assetsDir, 'favicon.svg'));
  // sample image for the markdown showcase
  cpSync(join(APP_ROOT, 'assets/showcase.png'), join(assetsDir, 'showcase.png'));
  // katex css and fonts
  const katexDist = join(APP_ROOT, 'node_modules/katex/dist');
  if (existsSync(katexDist)) {
    cpSync(katexDist, join(assetsDir, 'katex'), {
      recursive: true,
      filter: (src) => {
        const name = src.split('/').pop() ?? '';
        return (
          !name.endsWith('.js') &&
          !name.endsWith('.mjs') &&
          !name.endsWith('.map') &&
          name !== 'contrib'
        );
      },
    });
  }
}

async function buildClient() {
  const result = await Bun.build({
    entrypoints: [join(APP_ROOT, 'src/client/docs.ts')],
    outdir: join(DIST_DIR, 'assets'),
    target: 'browser',
    minify: true,
    sourcemap: 'none',
    naming: { entry: 'docs.js', chunk: 'chunk-[hash].[ext]', asset: '[name].[ext]' },
    splitting: true,
  });
  if (!result.success) {
    for (const log of result.logs) {
      process.stderr.write(`${String(log)}\n`);
    }
    throw new Error('Client bundle failed');
  }
}

// ---- output ----------------------------------------------------------------

rmSync(DIST_DIR, { recursive: true, force: true });
mkdirSync(DIST_DIR, { recursive: true });

let written = 0;
for (const page of pages) {
  const outDir = page.href === BASE ? DIST_DIR : join(DIST_DIR, page.href.slice(BASE.length));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'index.html'), renderPage(page));
  // Raw markdown alongside HTML, handy for LLMs and "view source".
  const rawRelative = page.href === BASE ? 'index.md' : `${page.href.slice(BASE.length)}index.md`;
  writeFileSync(join(DIST_DIR, rawRelative), page.markdown);
  written += 1;
}

writeCss();
copyAssets();
await buildClient();

writeFileSync(join(DIST_DIR, 'robots.txt'), 'User-agent: *\nAllow: /\n');
process.stdout.write(
  `docs: built ${written} pages into ${relative(REPO_ROOT, DIST_DIR)} (base ${BASE})\n`,
);

if (args.serve) {
  const server = Bun.serve({
    port: args.port,
    async fetch(request) {
      const url = new URL(request.url);
      let pathname = decodeURIComponent(url.pathname);
      if (!pathname.startsWith(BASE)) {
        return new Response('Not found', { status: 404 });
      }
      pathname = pathname.slice(BASE.length);
      const candidate = join(DIST_DIR, pathname);
      const check = (path: string) => {
        try {
          if (existsSync(path)) {
            const stat = Bun.file(path);
            return stat;
          }
        } catch {}
        return null;
      };
      if (pathname === '' || pathname.endsWith('/')) {
        const file = check(join(DIST_DIR, pathname, 'index.html'));
        if (file) {
          return new Response(file);
        }
      } else {
        const direct = check(candidate);
        if (direct) {
          return new Response(direct);
        }
        const dirIndex = check(join(candidate, 'index.html'));
        if (dirIndex) {
          return new Response(dirIndex);
        }
      }
      const notFound = check(join(DIST_DIR, '404.html')) ?? check(join(DIST_DIR, 'index.html'));
      return new Response(notFound ?? 'Not found', { status: 404 });
    },
  });
  process.stdout.write(`docs: serving http://localhost:${server.port}${BASE}\n`);
}
