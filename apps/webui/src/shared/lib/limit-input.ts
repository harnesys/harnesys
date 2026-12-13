export function parseOptionalLimit(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const value = Number(trimmed);
  return Number.isInteger(value) && value >= 1 ? value : undefined;
}

export function limitText(value: number | null | undefined): string {
  return value == null ? '' : String(value);
}
