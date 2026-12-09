const MAX_QUERY_TERMS = 16;
const MIN_TERM_LENGTH = 2;

export function queryTerms(query: string): string[] {
  const terms = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length >= MIN_TERM_LENGTH);
  return [...new Set(terms)].slice(0, MAX_QUERY_TERMS);
}

export function lexicalScore(terms: readonly string[], text: string, key: string | null): number {
  if (terms.length === 0) {
    return 0;
  }
  const haystack = `${key ?? ''}\n${text}`.toLowerCase();
  let matches = 0;
  for (const term of terms) {
    if (haystack.includes(term)) {
      matches += 1;
    }
  }
  return matches / terms.length;
}
