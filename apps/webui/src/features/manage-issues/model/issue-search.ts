import type { IssueRecord } from '@harnesys/studio-shared';

export function issueSearchTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

export function issueMatchesSearch(
  issue: Pick<IssueRecord, 'title' | 'description'>,
  query: string | undefined,
): boolean {
  if (query === undefined) {
    return true;
  }
  const tokens = issueSearchTokens(query);
  if (tokens.length === 0) {
    return true;
  }
  const words = `${issue.title} ${issue.description}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);
  return tokens.every((token) => words.some((word) => word.startsWith(token)));
}
