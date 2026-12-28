/**
 * Fixed runtime shared by Harnesys-exported MCP Apps. It contains no
 * interpolated data: initial app data is read from `window.__MCP_APP_DATA__`
 * when a host injects it, otherwise from the JSON block in the document. Host
 * notifications (`ui/notifications/tool-input`, `ui/notifications/tool-result`)
 * update app data and re-render through registered `onUpdate` listeners.
 */
export const APP_RUNTIME_SCRIPT = `
(() => {
  const dataEl = document.getElementById('harnesys-mcp-app-data');
  let initial = {};
  if (
    window.__MCP_APP_DATA__ &&
    typeof window.__MCP_APP_DATA__ === 'object' &&
    !Array.isArray(window.__MCP_APP_DATA__)
  ) {
    initial = window.__MCP_APP_DATA__;
  } else {
    try { initial = JSON.parse(dataEl ? dataEl.textContent || '{}' : '{}'); } catch {}
    if (!initial || typeof initial !== 'object' || Array.isArray(initial)) initial = {};
  }
  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      window.parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*');
    });
  }
  function notify(method, params) {
    window.parent.postMessage({ jsonrpc: '2.0', method, params }, '*');
  }
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }
  function reportSize() {
    const height = Math.ceil(document.documentElement.scrollHeight || document.body.scrollHeight || 0);
    const width = Math.ceil(document.documentElement.scrollWidth || document.body.scrollWidth || 0);
    notify('ui/notifications/size-changed', { width, height });
  }
  function extractResultData(params) {
    if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
    if (typeof params.approvalId === 'string') return params;
    if (typeof params.title === 'string' && typeof params.summary === 'string') return params;
    if (
      params.structuredContent &&
      typeof params.structuredContent === 'object' &&
      !Array.isArray(params.structuredContent)
    ) {
      return params.structuredContent;
    }
    if (params.data && typeof params.data === 'object' && !Array.isArray(params.data)) return params.data;
    if (params.result && typeof params.result === 'object' && !Array.isArray(params.result)) {
      const nested = extractResultData(params.result);
      return nested || params.result;
    }
    if (Array.isArray(params.content)) {
      for (const item of params.content) {
        if (!item || typeof item !== 'object' || item.type !== 'text' || typeof item.text !== 'string') continue;
        try {
          const parsed = JSON.parse(item.text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch {}
      }
    }
    return null;
  }
  function notifyUpdates() {
    for (const fn of listeners) {
      try { fn(app.data); } catch {}
    }
    reportSize();
  }
  const app = { data: initial, request, notify, reportSize, el };
  function applyData(next) {
    if (!next || typeof next !== 'object' || Array.isArray(next)) return false;
    app.data = Object.assign({}, app.data, next);
    window.__MCP_APP_DATA__ = app.data;
    notifyUpdates();
    return true;
  }
  app.setData = applyData;
  app.onUpdate = function (fn) {
    if (typeof fn !== 'function') return;
    listeners.push(fn);
    try { fn(app.data); } catch {}
  };
  window.__MCP_APP_DATA__ = app.data;
  window.__harnesysMcpApp = app;
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.method === 'ui/notifications/tool-input' && msg.params && typeof msg.params === 'object') {
      const args = msg.params.arguments;
      if (args && typeof args === 'object' && !Array.isArray(args)) {
        app.data.toolInput = args;
        notifyUpdates();
      }
      return;
    }
    if (msg.method === 'ui/notifications/tool-result') {
      const next = extractResultData(msg.params);
      if (next) applyData(next);
      else if (msg.params && typeof msg.params === 'object' && !Array.isArray(msg.params)) {
        applyData({ toolResult: msg.params });
      }
      return;
    }
    if (
      msg.method === 'ui/notifications/host-context-changed' &&
      msg.params &&
      typeof msg.params === 'object' &&
      !Array.isArray(msg.params)
    ) {
      app.data.hostContext = Object.assign({}, app.data.hostContext || {}, msg.params);
      notifyUpdates();
      return;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      const entry = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(String(msg.error.message || 'MCP App request failed')));
      else entry.resolve(msg.result);
    }
  });
  request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appCapabilities: { availableDisplayModes: ['inline'] },
    clientInfo: { name: 'harnesys-mcp-app', version: '1.0.0' }
  }).then((result) => {
    if (result && result.hostContext) app.data.hostContext = result.hostContext;
    notify('ui/notifications/initialized', {});
    reportSize();
  }).catch(() => {});
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(reportSize).observe(document.documentElement);
  }
  window.addEventListener('resize', reportSize);
})();
`.trim();

export const APPROVAL_SCRIPT = `
(() => {
  const root = document.getElementById('harnesys-approval-root');
  const app = window.__harnesysMcpApp;
  if (!root || !app) return;
  const el = app.el;
  let statusText = '';
  function render(data) {
    const options = Array.isArray(data.options) ? data.options : [];
    root.replaceChildren();
    const heading = el('h1', data.title || 'Approval required');
    if (typeof data.kind === 'string' && data.kind.length > 0) {
      heading.appendChild(document.createTextNode(' '));
      heading.appendChild(el('span', data.kind, 'badge'));
    }
    root.appendChild(heading);
    root.appendChild(el('p', data.question || ''));
    if (typeof data.context === 'string' && data.context.length > 0) {
      root.appendChild(el('p', data.context, 'status'));
    }
    const form = el('form');
    form.id = 'harnesys-approval-form';
    if (options.length > 0) {
      const optionsEl = el('div');
      optionsEl.className = 'options';
      optionsEl.setAttribute('role', 'radiogroup');
      for (const option of options) {
        if (!option || typeof option.id !== 'string' || typeof option.label !== 'string') continue;
        const label = el('label', undefined, 'option');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'option';
        input.value = option.id;
        label.appendChild(input);
        const text = el('span');
        text.appendChild(el('span', option.label));
        if (typeof option.description === 'string' && option.description.length > 0) {
          text.appendChild(el('span', option.description, 'option-desc'));
        }
        label.appendChild(text);
        optionsEl.appendChild(label);
      }
      form.appendChild(optionsEl);
    }
    if (data.allowFreeText === true) {
      const noteLabel = el('label', 'Note (optional)');
      noteLabel.htmlFor = 'harnesys-approval-note';
      form.appendChild(noteLabel);
      const note = document.createElement('textarea');
      note.id = 'harnesys-approval-note';
      note.name = 'note';
      form.appendChild(note);
    }
    const submit = el('button', 'Submit');
    submit.type = 'submit';
    form.appendChild(submit);
    root.appendChild(form);
    const status = el('div', statusText, 'status');
    status.id = 'harnesys-approval-status';
    status.setAttribute('role', 'status');
    root.appendChild(status);
  }
  root.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!form || form.id !== 'harnesys-approval-form') return;
    event.preventDefault();
    const data = app.data || {};
    const checked = form.querySelector('input[name="option"]:checked');
    const noteEl = document.getElementById('harnesys-approval-note');
    const note = noteEl && typeof noteEl.value === 'string' ? noteEl.value.trim() : '';
    const args = { approvalId: data.approvalId };
    if (checked) args.decision = checked.value;
    if (note) args.note = note;
    const submit = form.querySelector('button[type="submit"]');
    const status = document.getElementById('harnesys-approval-status');
    if (submit) submit.disabled = true;
    statusText = 'Submitting...';
    if (status) status.textContent = statusText;
    try {
      await app.request('tools/call', {
        name: typeof data.toolName === 'string' ? data.toolName : 'approval_decide',
        arguments: args
      });
      statusText = 'Submitted.';
      if (status) status.textContent = statusText;
      app.reportSize();
    } catch (error) {
      statusText = error && error.message ? error.message : 'Submission failed.';
      if (status) status.textContent = statusText;
      if (submit) submit.disabled = false;
      app.reportSize();
    }
  });
  app.onUpdate(render);
})();
`.trim();

export const AGENT_RESULT_SCRIPT = `
(() => {
  const root = document.getElementById('harnesys-agent-result-root');
  const app = window.__harnesysMcpApp;
  if (!root || !app) return;
  const el = app.el;
  function render(data) {
    const details = Array.isArray(data.details) ? data.details : [];
    root.replaceChildren();
    root.appendChild(el('h1', data.title || 'Agent result'));
    root.appendChild(el('span', data.status || 'completed', 'badge'));
    const summary = el('p', data.summary || '');
    summary.style.marginTop = '10px';
    root.appendChild(summary);
    const valid = details.filter(
      (detail) => detail && typeof detail.label === 'string' && typeof detail.value === 'string'
    );
    if (valid.length === 0) return;
    const list = el('dl', undefined, 'meta');
    for (const detail of valid) {
      const row = document.createElement('div');
      row.appendChild(el('dt', detail.label));
      const value = el('dd', detail.value);
      value.style.margin = '0';
      row.appendChild(value);
      list.appendChild(row);
    }
    root.appendChild(list);
  }
  app.onUpdate(render);
})();
`.trim();
