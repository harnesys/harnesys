import { stripPreviewThemeFromUrl } from './preview-navigation';

export const PREVIEW_BRIDGE_SOURCE = 'harnesys-preview';
export const PREVIEW_HOST_SOURCE = 'harnesys-preview-host';
export const MAX_PREVIEW_CONSOLE_LOGS = 500;
export const INSPECTOR_LABEL = 'Select element for chat';

export type PreviewConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'result';

export interface PreviewLocation {
  path: string;
  title: string;
  url: string;
}

export interface PreviewElementRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PreviewElementInfo {
  selector: string;
  tag: string;
  id: string;
  classes: string[];
  text: string;
  html: string;
  url: string;
  rect: PreviewElementRect;
  styles: Record<string, string>;
}

export interface PreviewConsoleEntry {
  id: string;
  level: PreviewConsoleLevel;
  text: string;
  timestamp: number | null;
}

export type PreviewBridgeEvent =
  | { type: 'ready'; location: PreviewLocation }
  | { type: 'location'; location: PreviewLocation }
  | {
      type: 'console';
      level: PreviewConsoleLevel;
      args: string[];
      timestamp: number | null;
    }
  | { type: 'element'; element: PreviewElementInfo }
  | { type: 'eval-result'; id: string; ok: boolean; value: string }
  | { type: 'inspector-stopped' }
  | { type: 'new-tab'; url: string };

export type PreviewHostMessage =
  | { action: 'inspector-start' }
  | { action: 'inspector-stop' }
  | { action: 'eval'; id: string; code: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readString(record: Record<string, unknown>, key: string, fallback = ''): string {
  const value = record[key];
  return typeof value === 'string' ? value : fallback;
}

function readNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseTimestamp(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const items: unknown[] = value;
  return items.filter((item): item is string => typeof item === 'string');
}

function parseElementRect(value: unknown): PreviewElementRect {
  if (!isRecord(value)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return {
    x: readNumber(value.x),
    y: readNumber(value.y),
    width: readNumber(value.width),
    height: readNumber(value.height),
  };
}

function parseElementStyles(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  const styles: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') {
      styles[key] = entry;
    }
  }
  return styles;
}

function parseLocation(record: Record<string, unknown>): PreviewLocation {
  return {
    path: readString(record, 'path', '/'),
    title: readString(record, 'title'),
    url: readString(record, 'url'),
  };
}

function parseConsoleLevel(value: unknown): PreviewConsoleLevel {
  if (value === 'info' || value === 'warn' || value === 'error' || value === 'debug') {
    return value;
  }
  return 'log';
}

function parseConsoleArgs(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const items: unknown[] = value;
  return items.map((item) => {
    if (typeof item === 'string') {
      return item;
    }
    if (item === null || item === undefined) {
      return String(item);
    }
    return typeof item === 'object' ? JSON.stringify(item) : String(item);
  });
}

function parseElement(record: Record<string, unknown>): PreviewElementInfo {
  return {
    selector: readString(record, 'selector'),
    tag: readString(record, 'tag'),
    id: readString(record, 'id'),
    classes: parseStringList(record.classes),
    text: readString(record, 'text'),
    html: readString(record, 'html'),
    url: readString(record, 'url'),
    rect: parseElementRect(record.rect),
    styles: parseElementStyles(record.styles),
  };
}

export function parseBridgeMessage(data: unknown): PreviewBridgeEvent | null {
  if (!isRecord(data) || data.source !== PREVIEW_BRIDGE_SOURCE) {
    return null;
  }
  const event = data.event;
  if (event === 'ready' || event === 'location') {
    return { type: event, location: parseLocation(data) };
  }
  if (event === 'console') {
    return {
      type: 'console',
      level: parseConsoleLevel(data.level),
      args: parseConsoleArgs(data.args),
      timestamp: parseTimestamp(data.timestamp),
    };
  }
  if (event === 'element') {
    return { type: 'element', element: parseElement(data) };
  }
  if (event === 'eval-result') {
    const id = readString(data, 'id');
    if (!id) {
      return null;
    }
    return {
      type: 'eval-result',
      id,
      ok: data.ok === true,
      value: readString(data, 'value'),
    };
  }
  if (event === 'inspector-stopped') {
    return { type: 'inspector-stopped' };
  }
  if (event === 'new-tab') {
    const url = readString(data, 'url');
    return url ? { type: 'new-tab', url } : null;
  }
  return null;
}

export function postToPreview(
  iframe: HTMLIFrameElement | null,
  sessionUrl: string,
  message: PreviewHostMessage,
): void {
  const target = iframe?.contentWindow;
  if (!target || !sessionUrl) {
    return;
  }
  try {
    target.postMessage({ source: PREVIEW_HOST_SOURCE, ...message }, new URL(sessionUrl).origin);
  } catch {}
}

export function appendPreviewLog(
  logs: PreviewConsoleEntry[],
  entry: PreviewConsoleEntry,
): PreviewConsoleEntry[] {
  const next = [...logs, entry];
  if (next.length > MAX_PREVIEW_CONSOLE_LOGS) {
    return next.slice(next.length - MAX_PREVIEW_CONSOLE_LOGS);
  }
  return next;
}

function singleLineText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function previewElementChipLabel(element: PreviewElementInfo): string {
  const tag = singleLineText(element.tag) || 'element';
  const id = singleLineText(element.id);
  const firstClass = singleLineText(element.classes[0] ?? '').split(' ')[0] ?? '';
  const target = truncateText(
    `${tag}${id ? `#${id}` : ''}${firstClass ? `.${firstClass}` : ''}`,
    96,
  );
  const description = truncateText(
    singleLineText(element.text) || singleLineText(element.selector),
    60,
  );
  return truncateText(description ? `${target} · ${description}` : target, 160);
}

export function formatElementContext(element: PreviewElementInfo, fallbackUrl = ''): string {
  const pageUrl = stripPreviewThemeFromUrl(element.url) || stripPreviewThemeFromUrl(fallbackUrl);
  const classes = element.classes.join(' ');
  const styleEntries = Object.entries(element.styles);
  const lines = [
    `Selected element from ${pageUrl}:`,
    `Selector: ${element.selector}`,
    `Tag: ${element.tag}`,
    `Id: ${element.id || '(none)'}`,
    `Classes: ${classes || '(none)'}`,
    `Text: ${element.text || '(empty)'}`,
    `Rect: x=${element.rect.x}, y=${element.rect.y}, width=${element.rect.width}, height=${element.rect.height}`,
  ];
  if (styleEntries.length > 0) {
    lines.push('Styles:', ...styleEntries.map(([key, value]) => `  ${key}: ${value}`));
  }
  lines.push('```html', element.html, '```');
  return lines.join('\n');
}
