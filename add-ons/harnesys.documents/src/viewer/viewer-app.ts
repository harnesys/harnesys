import * as mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { sanitizeDocxHtml } from './sanitize-html.ts';

interface ViewerTheme {
  dark?: boolean;
  colors?: Record<string, string>;
}

interface ViewerInitPayload {
  type: 'viewer.init';
  path?: string;
  content?: string;
  encoding?: 'utf8' | 'base64';
  theme?: ViewerTheme;
}

interface ViewerThemePayload {
  type: 'viewer.theme';
  theme?: ViewerTheme;
}

interface SheetView {
  name: string;
  headers: string[];
  rows: string[][];
}

function decodeBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function applyTheme(theme: ViewerTheme | undefined): void {
  const root = document.documentElement;
  const colors = theme?.colors ?? {};
  for (const [name, value] of Object.entries(colors)) {
    if (name.startsWith('--') && typeof value === 'string') {
      root.style.setProperty(name, value);
    }
  }
  root.style.colorScheme = theme?.dark === true ? 'dark' : 'light';
}

function renderMessage(container: HTMLElement, text: string, isError = false): void {
  container.replaceChildren();
  const box = document.createElement('div');
  box.className = isError ? 'state-message state-error' : 'state-message';
  box.textContent = text;
  container.appendChild(box);
}

function renderSheetTable(sheet: SheetView): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'table-wrap';
  if (sheet.headers.length === 0 && sheet.rows.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-sheet';
    empty.textContent = '(empty sheet)';
    wrap.appendChild(empty);
    return wrap;
  }
  const table = document.createElement('table');
  table.className = 'xlsx-table';
  const thead = document.createElement('thead');
  const headTr = document.createElement('tr');
  const colCount = Math.max(
    sheet.headers.length,
    sheet.rows.reduce((max, row) => Math.max(max, row.length), 0),
  );
  for (let c = 0; c < colCount; c += 1) {
    const th = document.createElement('th');
    th.textContent = sheet.headers[c] ?? '';
    headTr.appendChild(th);
  }
  thead.appendChild(headTr);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const row of sheet.rows) {
    const tr = document.createElement('tr');
    for (let c = 0; c < colCount; c += 1) {
      const td = document.createElement('td');
      td.textContent = row[c] ?? '';
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

function renderWorkbook(
  container: HTMLElement,
  tabsEl: HTMLElement,
  summaryEl: HTMLElement,
  bytes: Uint8Array<ArrayBuffer>,
): void {
  const workbook = XLSX.read(bytes, { type: 'array' });
  const sheets: SheetView[] = workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const rows = sheet
      ? XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: '',
          raw: false,
        })
      : [];
    const normalized = rows.map((row) =>
      Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : [],
    );
    const [headers = [], ...body] = normalized;
    return { name: sheetName, headers, rows: body };
  });

  summaryEl.textContent = `${sheets.length.toLocaleString('en-US')} ${sheets.length === 1 ? 'sheet' : 'sheets'}`;
  tabsEl.replaceChildren();
  if (sheets.length === 0) {
    tabsEl.hidden = true;
    renderMessage(container, 'Workbook contains no sheets.');
    return;
  }

  let activeIndex = 0;
  const selectSheet = (index: number): void => {
    activeIndex = index;
    const buttons = tabsEl.querySelectorAll('button');
    buttons.forEach((btn, idx) => {
      btn.setAttribute('aria-selected', idx === activeIndex ? 'true' : 'false');
      btn.classList.toggle('active', idx === activeIndex);
    });
    const active = sheets[activeIndex];
    if (!active) {
      return;
    }
    container.replaceChildren(renderSheetTable(active));
  };

  tabsEl.hidden = sheets.length <= 1;
  sheets.forEach((sheet, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sheet-tab';
    btn.setAttribute('role', 'tab');
    btn.textContent = sheet.name;
    btn.addEventListener('click', () => selectSheet(idx));
    tabsEl.appendChild(btn);
  });

  selectSheet(0);
}

async function renderDocx(
  container: HTMLElement,
  tabsEl: HTMLElement,
  summaryEl: HTMLElement,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<void> {
  tabsEl.hidden = true;
  tabsEl.replaceChildren();
  summaryEl.textContent = 'Word document';
  const result = await mammoth.convertToHtml({ arrayBuffer: bytes.buffer });
  const safeHtml = sanitizeDocxHtml(result.value);
  const article = document.createElement('article');
  article.className = 'docx-body';
  // HTML has been strictly sanitized through sanitizeDocxHtml (allowlist tags/attrs/URLs).
  article.innerHTML = safeHtml;
  container.replaceChildren(article);
}

async function renderDocumentPayload(
  contentEl: HTMLElement,
  tabsEl: HTMLElement,
  summaryEl: HTMLElement,
  path: string,
  content: string,
): Promise<void> {
  const bytes = decodeBase64ToBytes(content);
  const lower = path.toLowerCase();
  if (lower.endsWith('.docx')) {
    await renderDocx(contentEl, tabsEl, summaryEl, bytes);
    return;
  }
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    renderWorkbook(contentEl, tabsEl, summaryEl, bytes);
    return;
  }
  renderMessage(contentEl, `Unsupported document format: ${path}`, true);
}

function bootstrap(): void {
  const nameEl = document.getElementById('doc-name');
  const summaryEl = document.getElementById('doc-summary');
  const widthBtn = document.getElementById('toggle-width');
  const tabsEl = document.getElementById('sheet-tabs');
  const contentEl = document.getElementById('doc-content');
  const cardEl = document.getElementById('doc-card');

  if (!nameEl || !summaryEl || !widthBtn || !tabsEl || !contentEl || !cardEl) {
    return;
  }

  let fullWidth = false;
  widthBtn.addEventListener('click', () => {
    fullWidth = !fullWidth;
    cardEl.classList.toggle('full-width', fullWidth);
    widthBtn.textContent = fullWidth ? 'Fit width' : 'Full width';
  });

  const handleInit = async (data: ViewerInitPayload): Promise<void> => {
    const path = typeof data.path === 'string' ? data.path : '';
    const content = typeof data.content === 'string' ? data.content : '';
    nameEl.textContent = path || 'Document';
    nameEl.title = path;
    applyTheme(data.theme);

    if (data.encoding !== 'base64') {
      renderMessage(contentEl, 'Expected base64-encoded binary document content.', true);
      return;
    }
    renderMessage(contentEl, 'Rendering document...');
    try {
      await renderDocumentPayload(contentEl, tabsEl, summaryEl, path, content);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      renderMessage(contentEl, `Could not render document: ${detail}`, true);
    }
  };

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window.parent || typeof event.data !== 'object' || event.data === null) {
      return;
    }
    const data = event.data as ViewerInitPayload | ViewerThemePayload;
    if (data.type === 'viewer.init') {
      void handleInit(data);
      return;
    }
    if (data.type === 'viewer.theme') {
      applyTheme(data.theme);
    }
  });

  // Always post to wildcard origin because srcDoc sandbox has an opaque origin.
  window.parent.postMessage({ type: 'viewer.ready' }, '*');
}

bootstrap();
