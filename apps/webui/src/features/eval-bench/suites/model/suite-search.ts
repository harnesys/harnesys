export function matchesSuiteSearch(text: readonly (string | undefined)[], query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return true;
  }
  return text.some((value) => value?.toLowerCase().includes(normalized));
}
