export interface HighlightSegment {
  text: string;
  match: boolean;
}

export function threadSearchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length > 0);
}

export function highlightThreadText(text: string, query: string): HighlightSegment[] {
  const terms = [...new Set(threadSearchTerms(query))];
  if (text.length === 0) {
    return [];
  }
  if (terms.length === 0) {
    return [{ text, match: false }];
  }
  const pattern = new RegExp(
    `(${terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
    'iu',
  );
  return text
    .split(pattern)
    .map((part, index) => ({ text: part, match: index % 2 === 1 }))
    .filter((part) => part.text.length > 0);
}

export function authorLabel(hit: { role: 'user' | 'assistant'; author?: string }): string {
  if (hit.author !== undefined && hit.author.length > 0) {
    return hit.author;
  }
  return hit.role === 'user' ? 'You' : 'Agent';
}
