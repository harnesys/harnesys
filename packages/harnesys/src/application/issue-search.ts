export function issueSearchTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

export function sqliteIssueMatchQuery(tokens: readonly string[]): string | undefined {
  if (tokens.length === 0) {
    return undefined;
  }
  return tokens.map((token) => `"${token.replace(/"/g, '""')}"*`).join(' ');
}

export function postgresIssueTsQuery(tokens: readonly string[]): string | undefined {
  if (tokens.length === 0) {
    return undefined;
  }
  return tokens.map((token) => `${token}:*`).join(' & ');
}

export function issueMatchesSearch(
  issue: { title: string; description: string },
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
