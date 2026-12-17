import { studioPath } from '@/shared/config/routes';
import { asObject } from './tool-json';

export interface EvalToolLink {
  benchId: string;
  href: string;
  title: string | null;
  status: string | null;
}

const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const DEEP_LINK_PATTERN = new RegExp(`^/o/([^/?#]+)/evals/(${UUID_PATTERN})(?:[?#].*)?$`, 'i');
const UUID_RE = new RegExp(`^${UUID_PATTERN}$`, 'i');
const MAX_LINKS = 5;
const MAX_DEPTH = 4;

function parseDeepLink(value: string): { href: string; benchId: string } | null {
  const match = DEEP_LINK_PATTERN.exec(value.trim());
  const benchId = match?.[2];
  if (!match || !benchId) {
    return null;
  }
  const base = value.trim().split(/[?#]/)[0] ?? value.trim();
  return { href: base, benchId: benchId.toLowerCase() };
}

function asStringField(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return null;
}

function linkFromRecord(
  record: Record<string, unknown>,
  orgId: string | null,
): EvalToolLink | null {
  const title = asStringField(record, ['title', 'name', 'label']);
  const status = asStringField(record, ['status']);
  const deepLink = asStringField(record, ['deepLink', 'deep_link']);
  if (deepLink) {
    const parsed = parseDeepLink(deepLink);
    if (parsed) {
      return { ...parsed, title, status };
    }
  }
  const benchId = asStringField(record, ['benchId', 'bench_id']);
  if (benchId && UUID_RE.test(benchId) && orgId) {
    return {
      benchId: benchId.toLowerCase(),
      href: studioPath.eval(orgId, benchId),
      title,
      status,
    };
  }
  return null;
}

function collectLinks(
  node: unknown,
  orgId: string | null,
  links: EvalToolLink[],
  seen: Set<string>,
  depth: number,
): void {
  if (depth > MAX_DEPTH || links.length >= MAX_LINKS) {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectLinks(item, orgId, links, seen, depth + 1);
      if (links.length >= MAX_LINKS) {
        return;
      }
    }
    return;
  }
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        collectLinks(JSON.parse(trimmed), orgId, links, seen, depth + 1);
        return;
      } catch {}
    }
    const parsed = parseDeepLink(trimmed);
    if (parsed && !seen.has(parsed.benchId)) {
      links.push({ ...parsed, title: null, status: null });
      seen.add(parsed.benchId);
    }
    return;
  }
  const record = asObject(node);
  if (!record) {
    return;
  }
  const link = linkFromRecord(record, orgId);
  if (link && !seen.has(link.benchId)) {
    links.push(link);
    seen.add(link.benchId);
  }
  for (const value of Object.values(record)) {
    collectLinks(value, orgId, links, seen, depth + 1);
    if (links.length >= MAX_LINKS) {
      return;
    }
  }
}

function parseOutput(output: unknown): unknown {
  if (typeof output !== 'string') {
    return output;
  }
  const trimmed = output.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return trimmed;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export function parseEvalToolLinks(
  toolName: string,
  output: unknown,
  orgId: string | null,
): EvalToolLink[] {
  if (!toolName.toLowerCase().includes('eval')) {
    return [];
  }
  const parsed = parseOutput(output);
  const links: EvalToolLink[] = [];
  collectLinks(parsed, orgId, links, new Set(), 0);
  return links;
}
