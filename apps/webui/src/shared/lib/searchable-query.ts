export function isSearchableQuery(query: string | null | undefined): boolean {
  return typeof query === 'string' && query.trim().length > 0;
}
