export const PREVIEW_BRIDGE_SCRIPT_PATH = '/_harnesys/preview-bridge.js';

export const PREVIEW_BRIDGE_SCRIPT_TAG = `<script src="${PREVIEW_BRIDGE_SCRIPT_PATH}"></script>`;

export const PREVIEW_BRIDGE_SCRIPT = String.raw`(function () {
  if (window.__harnesysPreviewBridge) {
    return;
  }
  window.__harnesysPreviewBridge = true;

  var SOURCE = 'harnesys-preview';
  var HOST_SOURCE = 'harnesys-preview-host';
  var inspecting = false;
  var overlay = null;
  var hovered = null;
  var lastTitle = document.title;
  var originalWindowOpen = window.open;

  function post(event, payload) {
    try {
      var message = { source: SOURCE, event: event };
      if (payload) {
        for (var key in payload) {
          if (Object.prototype.hasOwnProperty.call(payload, key)) {
            message[key] = payload[key];
          }
        }
      }
      window.parent.postMessage(message, '*');
    } catch (err) {}
  }

  function truncate(value, max) {
    var text = String(value);
    return text.length > max ? text.slice(0, max) : text;
  }

  function serializeArg(value) {
    try {
      if (value === undefined) return 'undefined';
      if (value === null) return 'null';
      if (typeof value === 'string') return truncate(value, 2000);
      if (typeof value === 'number' || typeof value === 'boolean') return String(value);
      if (typeof value === 'bigint') return String(value) + 'n';
      if (typeof value === 'symbol') return value.toString();
      if (typeof value === 'function') return '[Function ' + (value.name || 'anonymous') + ']';
      if (value instanceof Error) {
        return value.name + ': ' + value.message + (value.stack ? '\n' + value.stack : '');
      }
      if (typeof Node !== 'undefined' && value instanceof Node) {
        return truncate(value.outerHTML || value.textContent || String(value), 2000);
      }
      if (typeof value === 'object') {
        var seen = [];
        var json = JSON.stringify(value, function (key, item) {
          if (typeof item === 'object' && item !== null) {
            if (typeof Node !== 'undefined' && item instanceof Node) {
              return item.outerHTML || item.textContent || '';
            }
            if (seen.indexOf(item) !== -1) return '[Circular]';
            seen.push(item);
          }
          if (typeof item === 'bigint') return String(item) + 'n';
          if (typeof item === 'function') return '[Function ' + (item.name || 'anonymous') + ']';
          if (typeof item === 'undefined') return 'undefined';
          if (item instanceof Error) {
            return item.name + ': ' + item.message + (item.stack ? '\n' + item.stack : '');
          }
          return item;
        });
        return truncate(json === undefined ? String(value) : json, 2000);
      }
      return truncate(String(value), 2000);
    } catch (err) {
      return '[Unserializable]';
    }
  }

  function sendConsole(level, args) {
    try {
      var list = Array.prototype.map.call(args, function (item) {
        return serializeArg(item);
      });
      post('console', { level: level, args: list, timestamp: Date.now() });
    } catch (err) {}
  }

  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
    try {
      var original = console[level];
      if (typeof original !== 'function') return;
      console[level] = function () {
        try {
          sendConsole(level, arguments);
        } catch (err) {}
        return original.apply(console, arguments);
      };
    } catch (err) {}
  });

  window.addEventListener('error', function (event) {
    sendConsole('error', [event.error || event.message || 'Script error']);
  });
  window.addEventListener('unhandledrejection', function (event) {
    sendConsole('error', ['Unhandled rejection', event.reason]);
  });

  function locationPayload() {
    return {
      path: location.pathname + location.search + location.hash,
      title: document.title,
      url: location.href,
    };
  }

  function postLocation() {
    post('location', locationPayload());
  }

  function postReady() {
    post('ready', locationPayload());
  }

  try {
    var originalPush = history.pushState;
    history.pushState = function () {
      var result = originalPush.apply(this, arguments);
      postLocation();
      return result;
    };
    var originalReplace = history.replaceState;
    history.replaceState = function () {
      var result = originalReplace.apply(this, arguments);
      postLocation();
      return result;
    };
  } catch (err) {}

  window.addEventListener('popstate', postLocation);
  window.addEventListener('hashchange', postLocation);

  function observeTitle() {
    if (!document.head) {
      window.addEventListener('DOMContentLoaded', observeTitle, { once: true });
      return;
    }
    try {
      var observer = new MutationObserver(function () {
        if (document.title !== lastTitle) {
          lastTitle = document.title;
          postLocation();
        }
      });
      observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    } catch (err) {}
  }
  observeTitle();

  function resolveUrl(raw) {
    try {
      if (raw === undefined || raw === null) return location.href;
      return new URL(String(raw), location.href).href;
    } catch (err) {
      return null;
    }
  }

  window.open = function () {
    if (inspecting) {
      return originalWindowOpen.apply(window, arguments);
    }
    var url = resolveUrl(arguments.length > 0 ? arguments[0] : '');
    if (url) post('new-tab', { url: url });
    return null;
  };

  function findBlankAnchor(node) {
    var current = node;
    while (current && current.nodeType === 1) {
      if (current.tagName === 'A' && (current.getAttribute('target') || '').toLowerCase() === '_blank') {
        return current;
      }
      current = current.parentElement;
    }
    return null;
  }

  document.addEventListener('click', function (event) {
    if (inspecting) return;
    var anchor = findBlankAnchor(event.target);
    if (!anchor) return;
    event.preventDefault();
    var url = resolveUrl(anchor.href || anchor.getAttribute('href'));
    if (url) post('new-tab', { url: url });
  }, true);

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === 'function') {
      return window.CSS.escape(value);
    }
    return String(value).replace(/[^a-zA-Z0-9_-]/g, function (char) {
      return '\\' + char;
    });
  }

  function segmentFor(element) {
    var tag = element.tagName.toLowerCase();
    var segment = tag;
    var testId = element.getAttribute('data-testid');
    if (testId) {
      segment += '[data-testid="' + testId.replace(/"/g, '\\"') + '"]';
    }
    if (element.id) {
      segment += '#' + cssEscape(element.id);
    } else if (element.parentElement) {
      var siblings = Array.prototype.filter.call(element.parentElement.children, function (child) {
        return child.tagName === element.tagName;
      });
      if (siblings.length > 1) {
        segment += ':nth-of-type(' + (siblings.indexOf(element) + 1) + ')';
      }
    }
    return segment;
  }

  function computeSelector(element) {
    if (!element || element.nodeType !== 1) return '';
    if (element.id) {
      var idSelector = '#' + cssEscape(element.id);
      try {
        if (document.querySelectorAll(idSelector).length === 1) return idSelector;
      } catch (err) {}
    }
    var parts = [];
    var node = element;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      parts.unshift(segmentFor(node));
      if (node.id || node.getAttribute('data-testid')) {
        var candidate = parts.join(' > ');
        try {
          if (document.querySelectorAll(candidate).length === 1) return candidate;
        } catch (err) {}
      }
      if (node === document.body) break;
      node = node.parentElement;
    }
    return parts.join(' > ');
  }

  function collectElement(element) {
    var rect = element.getBoundingClientRect();
    var style = window.getComputedStyle(element);
    return {
      selector: computeSelector(element),
      tag: element.tagName.toLowerCase(),
      id: element.id || '',
      classes: Array.prototype.slice.call(element.classList || []),
      text: truncate((element.textContent || '').trim(), 200),
      html: truncate(element.outerHTML || '', 2000),
      url: location.href,
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      styles: {
        display: style.display,
        position: style.position,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        color: style.color,
        backgroundColor: style.backgroundColor,
        padding: style.padding,
        margin: style.margin,
        borderRadius: style.borderRadius,
      },
    };
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.setAttribute('data-harnesys-preview-overlay', 'true');
    overlay.style.cssText = [
      'all: initial !important',
      'position: fixed !important',
      'pointer-events: none !important',
      'z-index: 2147483647 !important',
      'box-sizing: border-box !important',
      'display: block !important',
      'border: 2px solid #4f8cff !important',
      'background: rgba(79, 140, 255, 0.14) !important',
      'border-radius: 2px !important',
    ].join('; ');
    document.documentElement.appendChild(overlay);
    return overlay;
  }

  function positionOverlay(element) {
    if (!element || element.nodeType !== 1) return;
    var box = ensureOverlay();
    var rect = element.getBoundingClientRect();
    box.style.setProperty('top', rect.top + 'px', 'important');
    box.style.setProperty('left', rect.left + 'px', 'important');
    box.style.setProperty('width', rect.width + 'px', 'important');
    box.style.setProperty('height', rect.height + 'px', 'important');
  }

  function onInspectorMove(event) {
    var target = event.target;
    if (!target || target.nodeType !== 1) return;
    hovered = target;
    positionOverlay(target);
  }

  function onInspectorClick(event) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    var target = hovered || event.target;
    var info = target && target.nodeType === 1 ? collectElement(target) : null;
    if (info) post('element', info);
  }

  function onInspectorKeyDown(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    stopInspector(true);
  }

  function startInspector() {
    if (inspecting) return;
    inspecting = true;
    hovered = null;
    ensureOverlay();
    window.addEventListener('mousemove', onInspectorMove, true);
    window.addEventListener('click', onInspectorClick, true);
    window.addEventListener('keydown', onInspectorKeyDown, true);
  }

  function stopInspector(notify) {
    if (!inspecting) {
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      overlay = null;
      return;
    }
    inspecting = false;
    hovered = null;
    window.removeEventListener('mousemove', onInspectorMove, true);
    window.removeEventListener('click', onInspectorClick, true);
    window.removeEventListener('keydown', onInspectorKeyDown, true);
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    if (notify) post('inspector-stopped', null);
  }

  function stringifyValue(value) {
    if (typeof value === 'string') return value;
    if (value === undefined) return 'undefined';
    if (typeof value === 'function') return String(value);
    try {
      var json = JSON.stringify(value);
      return json === undefined ? String(value) : json;
    } catch (err) {
      return String(value);
    }
  }

  function runEval(message) {
    try {
      var value = (0, eval)(String(message.code));
      post('eval-result', { id: message.id, ok: true, value: stringifyValue(value) });
    } catch (err) {
      var text = err && err.message ? err.message : String(err);
      post('eval-result', { id: message.id, ok: false, value: text });
    }
  }

  window.addEventListener('message', function (event) {
    try {
      var data = event.data;
      if (!data || typeof data !== 'object' || data.source !== HOST_SOURCE) return;
      if (data.action === 'inspector-start') {
        startInspector();
      } else if (data.action === 'inspector-stop') {
        stopInspector(true);
      } else if (data.action === 'eval') {
        runEval(data);
      }
    } catch (err) {}
  });

  postReady();
  window.addEventListener('load', postReady);
})();`;
