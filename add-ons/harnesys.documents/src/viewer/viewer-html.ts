declare const __DOCUMENTS_VIEWER_BUNDLE__: string | undefined;

function inlineScriptBody(): string {
  const raw = typeof __DOCUMENTS_VIEWER_BUNDLE__ === 'string' ? __DOCUMENTS_VIEWER_BUNDLE__ : '';
  // Prevent any embedded "</script" sequence inside the bundle from prematurely closing the script tag.
  return raw.replace(/<\/(script)/gi, '<\\/$1');
}

export function buildViewerHtml(): string {
  const scriptBody = inlineScriptBody();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Documents Viewer</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body {
    display: flex;
    flex-direction: column;
    font: 13px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    color: var(--foreground, #ecedef);
    background: var(--background, #0f1114);
  }
  #toolbar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--border, #25282d);
    background: var(--card, #16191d);
    flex-shrink: 0;
  }
  #doc-name {
    font-weight: 600;
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  #doc-summary {
    color: var(--muted-foreground, #8a9098);
    font-size: 12px;
    white-space: nowrap;
  }
  #spacer { flex: 1; }
  #toggle-width {
    font: inherit;
    font-size: 12px;
    padding: 3px 10px;
    border: 1px solid var(--border, #25282d);
    border-radius: 6px;
    background: var(--background, #0f1114);
    color: var(--foreground, #ecedef);
    cursor: pointer;
  }
  #toggle-width:hover { background: var(--accent, #1c2025); }
  #sheet-tabs {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--border, #25282d);
    background: var(--card, #16191d);
    overflow-x: auto;
    flex-shrink: 0;
  }
  #sheet-tabs[hidden] { display: none; }
  .sheet-tab {
    font: inherit;
    font-size: 12px;
    padding: 4px 10px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--muted-foreground, #8a9098);
    cursor: pointer;
    white-space: nowrap;
  }
  .sheet-tab:hover {
    color: var(--foreground, #ecedef);
    background: var(--accent, #1c2025);
  }
  .sheet-tab.active {
    color: var(--foreground, #ecedef);
    background: var(--background, #0f1114);
    border-color: var(--border, #25282d);
    font-weight: 600;
  }
  #scroll-area {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 16px;
  }
  #doc-card {
    margin: 0 auto;
    width: 100%;
    max-width: 960px;
    border: 1px solid var(--border, #25282d);
    border-radius: 8px;
    background: var(--card, #16191d);
    padding: 20px 24px;
  }
  #doc-card.full-width { max-width: none; }
  .state-message {
    padding: 32px 16px;
    text-align: center;
    color: var(--muted-foreground, #8a9098);
  }
  .state-error { color: #f87171; }
  .docx-body h1 { font-size: 1.5rem; margin: 0 0 12px; font-weight: 600; }
  .docx-body h2 { font-size: 1.25rem; margin: 18px 0 8px; font-weight: 600; }
  .docx-body h3 { font-size: 1.05rem; margin: 14px 0 6px; font-weight: 600; }
  .docx-body p { margin: 0 0 10px; }
  .docx-body ul, .docx-body ol { margin: 0 0 12px; padding-left: 22px; }
  .docx-body li { margin-bottom: 4px; }
  .docx-body a { color: var(--primary, #60a5fa); text-decoration: underline; }
  .docx-body img { max-width: 100%; height: auto; }
  .docx-body blockquote {
    margin: 0 0 12px;
    padding-left: 12px;
    border-left: 3px solid var(--border, #25282d);
    color: var(--muted-foreground, #8a9098);
  }
  .docx-body table, .xlsx-table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 16px;
    font-size: 12px;
  }
  .docx-body th, .docx-body td, .xlsx-table th, .xlsx-table td {
    border: 1px solid var(--border, #25282d);
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
  }
  .docx-body th, .xlsx-table th {
    background: var(--muted, #1c2025);
    font-weight: 600;
  }
  .table-wrap { overflow-x: auto; }
  .xlsx-table td, .xlsx-table th { white-space: nowrap; }
  .xlsx-table tbody tr:nth-child(even) { background: rgba(128, 128, 128, 0.06); }
  .empty-sheet {
    padding: 20px;
    text-align: center;
    color: var(--muted-foreground, #8a9098);
  }
</style>
</head>
<body>
  <div id="toolbar">
    <span id="doc-name">Loading...</span>
    <span id="spacer"></span>
    <span id="doc-summary"></span>
    <button id="toggle-width" type="button">Full width</button>
  </div>
  <div id="sheet-tabs" role="tablist" hidden></div>
  <div id="scroll-area">
    <div id="doc-card">
      <div id="doc-content"><div class="state-message">Loading document...</div></div>
    </div>
  </div>
<script>${scriptBody}</script>
</body>
</html>
`;
}
