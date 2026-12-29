import type { ReactNode } from 'react';

export function normalizeSettingsQuery(query: string): string {
  return query.trim().toLowerCase();
}

export function matchesSettingsQuery(
  query: string,
  ...values: Array<string | null | undefined>
): boolean {
  const needle = normalizeSettingsQuery(query);
  if (!needle) {
    return true;
  }
  return values.some((value) => (value ?? '').toLowerCase().includes(needle));
}

export function HighlightedText({ text, query }: { text: string; query: string }) {
  const needle = normalizeSettingsQuery(query);
  if (!needle) {
    return <>{text}</>;
  }
  const lower = text.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let index = lower.indexOf(needle);
  while (index !== -1) {
    if (index > cursor) {
      parts.push(text.slice(cursor, index));
    }
    parts.push(
      <mark
        key={`match-${index}`}
        className="rounded-[2px] bg-live/20 text-foreground"
        data-testid="settings-search-highlight"
      >
        {text.slice(index, index + needle.length)}
      </mark>,
    );
    cursor = index + needle.length;
    index = lower.indexOf(needle, cursor);
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return <>{parts}</>;
}
