import type { ReactNode } from 'react';

export function normalizeSettingsQuery(query: string): string {
  return query.trim().toLowerCase();
}

export function settingsQueryTokens(query: string): string[] {
  return [...new Set(normalizeSettingsQuery(query).split(/\s+/).filter(Boolean))];
}

export interface TextMatchRange {
  start: number;
  end: number;
}

export function findSearchRanges(text: string, query: string): TextMatchRange[] {
  const tokens = settingsQueryTokens(query).sort((left, right) => right.length - left.length);
  if (tokens.length === 0 || text.length === 0) {
    return [];
  }
  const lower = text.toLowerCase();
  const ranges: TextMatchRange[] = [];
  for (const token of tokens) {
    let index = lower.indexOf(token);
    while (index !== -1) {
      const start = index;
      const end = index + token.length;
      if (!ranges.some((range) => start < range.end && end > range.start)) {
        ranges.push({ start, end });
      }
      index = lower.indexOf(token, end);
    }
  }
  return ranges.sort((left, right) => left.start - right.start);
}

export function matchesSettingsQuery(
  query: string,
  ...values: Array<string | null | undefined>
): boolean {
  const tokens = settingsQueryTokens(query);
  if (tokens.length === 0) {
    return true;
  }
  return values.some((value) => {
    const lower = (value ?? '').toLowerCase();
    return tokens.every((token) => lower.includes(token));
  });
}

export function HighlightedText({ text, query }: { text: string; query: string }) {
  const ranges = findSearchRanges(text, query);
  if (ranges.length === 0) {
    return <>{text}</>;
  }
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor) {
      continue;
    }
    if (range.start > cursor) {
      parts.push(text.slice(cursor, range.start));
    }
    parts.push(
      <mark
        key={`match-${range.start}`}
        className="rounded-[2px] bg-live/20 text-foreground"
        data-testid="settings-search-highlight"
      >
        {text.slice(range.start, range.end)}
      </mark>,
    );
    cursor = range.end;
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return <>{parts}</>;
}
