import { useMemo, useSyncExternalStore } from 'react';
import { WINDOW_SETTINGS_GROUPS } from '@/shared/config/settings-nav';
import { SETTINGS_STATIC_SEARCH_DOCS } from './settings-search-index.generated';
import { settingsQueryTokens } from './settings-search-text';

export interface SettingsSearchMatch {
  category: string;
  count: number;
  snippet: string | null;
  score: number;
}

interface SearchDoc {
  text: string;
  weight: number;
  source: 'label' | 'description' | 'static' | 'page';
}

const pageTexts = new Map<string, string>();
const listeners = new Set<() => void>();
let indexVersion = 0;

function pageKey(orgId: string, category: string): string {
  return `${orgId}:${category}`;
}

export function recordSettingsPageText(orgId: string, category: string, text: string): void {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!orgId || normalized.length < 2) {
    return;
  }
  const key = pageKey(orgId, category);
  if (pageTexts.get(key) === normalized) {
    return;
  }
  pageTexts.set(key, normalized);
  indexVersion += 1;
  for (const listener of listeners) {
    listener();
  }
}

function subscribeSettingsPageTexts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSettingsPageTextsVersion(): number {
  return indexVersion;
}

function pageTextsForOrg(orgId: string): Map<string, string> {
  const result = new Map<string, string>();
  const prefix = `${orgId}:`;
  for (const [key, text] of pageTexts) {
    if (key.startsWith(prefix)) {
      result.set(key.slice(prefix.length), text);
    }
  }
  return result;
}

function countOccurrences(lower: string, token: string): number {
  let count = 0;
  let index = lower.indexOf(token);
  while (index !== -1) {
    count += 1;
    index = lower.indexOf(token, index + token.length);
  }
  return count;
}

function snippetOf(text: string, tokens: string[], radius = 52): string {
  const lower = text.toLowerCase();
  let first = -1;
  for (const token of tokens) {
    const index = lower.indexOf(token);
    if (index !== -1 && (first === -1 || index < first)) {
      first = index;
    }
  }
  if (first === -1) {
    return text.length > radius * 2 ? `${text.slice(0, radius * 2).trim()}…` : text;
  }
  const start = Math.max(0, first - radius);
  const end = Math.min(text.length, first + radius * 2);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

function docsForCategory(category: string, pageText: string | undefined): SearchDoc[] {
  const docs: SearchDoc[] = [];
  const staticStrings = SETTINGS_STATIC_SEARCH_DOCS[category] ?? [];
  for (const text of staticStrings) {
    docs.push({ text, weight: 1, source: 'static' });
  }
  if (pageText) {
    docs.push({ text: pageText, weight: 1, source: 'page' });
  }
  return docs;
}

function matchedDocCount(doc: SearchDoc, tokens: string[]): number {
  const lower = doc.text.toLowerCase();
  if (!tokens.every((token) => lower.includes(token))) {
    return 0;
  }
  let count = 0;
  for (const token of tokens) {
    count += countOccurrences(lower, token);
  }
  return count;
}

function evaluateDocs(
  docs: SearchDoc[],
  tokens: string[],
): { count: number; score: number; snippet: string | null } {
  let count = 0;
  let score = 0;
  let snippet: string | null = null;
  let snippetLength = Number.POSITIVE_INFINITY;
  for (const doc of docs) {
    const docCount = matchedDocCount(doc, tokens);
    if (docCount === 0) {
      continue;
    }
    count += docCount;
    score += doc.weight * Math.min(docCount, 4);
    if (doc.source === 'static' || doc.source === 'page') {
      const text = snippetOf(doc.text, tokens);
      if (text.length < snippetLength) {
        snippet = text;
        snippetLength = text.length;
      }
    }
  }
  return { count, score, snippet };
}

export function searchSettings(orgId: string, query: string): Record<string, SettingsSearchMatch> {
  const tokens = settingsQueryTokens(query);
  if (tokens.length === 0) {
    return {};
  }
  const dynamicPages = pageTextsForOrg(orgId);
  const matches: Record<string, SettingsSearchMatch> = {};
  for (const group of WINDOW_SETTINGS_GROUPS) {
    for (const item of group.items) {
      const docs: SearchDoc[] = [
        { text: item.label, weight: 4, source: 'label' },
        ...(item.description
          ? [{ text: item.description, weight: 2, source: 'description' as const }]
          : []),
        ...docsForCategory(item.id, dynamicPages.get(item.id)),
      ];
      const result = evaluateDocs(docs, tokens);
      if (result.score === 0) {
        continue;
      }
      matches[item.id] = {
        category: item.id,
        count: result.count,
        snippet: result.snippet ?? item.description ?? item.label,
        score: result.score,
      };
    }
  }
  return matches;
}

export function useSettingsSearchMatches(
  orgId: string,
  query: string,
): Record<string, SettingsSearchMatch> {
  const version = useSyncExternalStore(
    subscribeSettingsPageTexts,
    getSettingsPageTextsVersion,
    getSettingsPageTextsVersion,
  );
  return useMemo(() => {
    void version;
    return searchSettings(orgId, query);
  }, [orgId, query, version]);
}
