import { isValidPreviewPort } from '@/features/ide';

export const PREVIEW_ADDRESS_ERROR = 'Enter a valid local path or http(s) website address';
export const MAX_PREVIEW_HISTORY = 100;

export type PreviewAddress =
  | { kind: 'path'; path: string }
  | { kind: 'port'; port: number; path: string }
  | { kind: 'external'; url: string }
  | { kind: 'invalid' };

export type PreviewAddressTarget = { url: string } | { port?: number; path: string };

export interface PreviewHistory {
  paths: string[];
  index: number;
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const PREVIEW_THEME_QUERY_PARAM = '__preview_theme';

export function normalizePreviewPath(path: string | undefined): string {
  const raw = typeof path === 'string' ? path.trim() : '';
  if (!raw) {
    return '/';
  }
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function isLocalHostname(hostname: string): boolean {
  return LOCAL_HOSTNAMES.has(hostname.toLowerCase());
}

function isAbsoluteAddress(raw: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    return true;
  }
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(raw);
}

function parseAbsoluteAddress(raw: string): URL | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`;
  try {
    return new URL(withScheme);
  } catch {
    return null;
  }
}

function urlPath(url: URL): string {
  const clean = new URL(url.toString());
  clean.searchParams.delete(PREVIEW_THEME_QUERY_PARAM);
  return `${clean.pathname || '/'}${clean.search}${clean.hash}`;
}

export function stripPreviewThemeFromPath(path: string): string {
  const normalized = normalizePreviewPath(path);
  try {
    return urlPath(new URL(normalized, 'http://preview.local'));
  } catch {
    return normalized;
  }
}

export function stripPreviewThemeFromUrl(url: string): string {
  if (!url) {
    return url;
  }
  try {
    const clean = new URL(url);
    clean.searchParams.delete(PREVIEW_THEME_QUERY_PARAM);
    return clean.toString();
  } catch {
    return stripPreviewThemeFromPath(url);
  }
}

export function previewOriginOf(url: string | null | undefined): string | null {
  if (!url) {
    return null;
  }
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function resolveDisplayAddress(
  addressOrigin: string | null | undefined,
  path: string,
): string {
  const normalized = stripPreviewThemeFromPath(path);
  return addressOrigin ? `${addressOrigin}${normalized}` : normalized;
}

export function parsePreviewAddress(
  input: string,
  sessionUrl: string,
  addressOrigin?: string | null,
): PreviewAddress {
  const raw = input.trim();
  if (!raw) {
    return { kind: 'path', path: '/' };
  }
  if (!isAbsoluteAddress(raw)) {
    return { kind: 'path', path: normalizePreviewPath(raw) };
  }
  const url = parseAbsoluteAddress(raw);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    return { kind: 'invalid' };
  }
  if (previewOriginOf(sessionUrl) === url.origin) {
    return { kind: 'path', path: urlPath(url) };
  }
  const targetOrigin = previewOriginOf(addressOrigin);
  if (targetOrigin && targetOrigin === url.origin) {
    return { kind: 'path', path: urlPath(url) };
  }
  if (isLocalHostname(url.hostname) && url.port) {
    const port = Number(url.port);
    if (isValidPreviewPort(port)) {
      return { kind: 'port', port, path: urlPath(url) };
    }
  }
  return { kind: 'external', url: url.toString() };
}

export function previewAddressTarget(
  address: PreviewAddress,
  currentPort: number | null,
): PreviewAddressTarget | null {
  if (address.kind === 'invalid') {
    return null;
  }
  if (address.kind === 'external') {
    return { url: address.url };
  }
  const port = address.kind === 'port' ? address.port : currentPort;
  return port !== null ? { port, path: address.path } : { path: address.path };
}

export function resolveExternalDisplayUrl(externalUrl: string | null, path: string): string {
  if (!externalUrl) {
    return '';
  }
  try {
    return `${new URL(externalUrl).origin}${normalizePreviewPath(path)}`;
  } catch {
    return externalUrl;
  }
}

export function resolvePreviewUrl(sessionUrl: string, path: string): string {
  try {
    return new URL(normalizePreviewPath(path), sessionUrl).toString();
  } catch {
    return sessionUrl;
  }
}

export function createPreviewHistory(path = '/'): PreviewHistory {
  return { paths: [normalizePreviewPath(path)], index: 0 };
}

export function previewHistoryPath(history: PreviewHistory): string {
  return history.paths[history.index] ?? '/';
}

export function pushPreviewHistory(history: PreviewHistory, path: string): PreviewHistory {
  const nextPath = normalizePreviewPath(path);
  if (previewHistoryPath(history) === nextPath) {
    return history;
  }
  const paths = [...history.paths.slice(0, history.index + 1), nextPath];
  if (paths.length > MAX_PREVIEW_HISTORY) {
    const trimmed = paths.slice(paths.length - MAX_PREVIEW_HISTORY);
    return { paths: trimmed, index: trimmed.length - 1 };
  }
  return { paths, index: paths.length - 1 };
}

export function stepPreviewHistory(history: PreviewHistory, delta: -1 | 1): PreviewHistory {
  const nextIndex = history.index + delta;
  if (nextIndex < 0 || nextIndex >= history.paths.length) {
    return history;
  }
  return { ...history, index: nextIndex };
}
