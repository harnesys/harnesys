export type ProviderHeadersParseResult =
  | { ok: true; headers: Record<string, string> }
  | { ok: false; error: string };

export function formatProviderHeaders(headers: Record<string, string> | undefined): string {
  if (!headers) {
    return '';
  }
  return Object.entries(headers)
    .map(([name, value]) => `${name}: ${value}`)
    .join('\n');
}

export function parseProviderHeaders(text: string): ProviderHeadersParseResult {
  const headers: Record<string, string> = {};
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (line.trim() === '') {
      continue;
    }
    const separator = line.indexOf(':');
    if (separator <= 0) {
      return { ok: false, error: `Line ${index + 1}: use "Name: value"` };
    }
    const name = line.slice(0, separator).trim();
    if (name === '') {
      return { ok: false, error: `Line ${index + 1}: header name cannot be empty` };
    }
    headers[name] = line.slice(separator + 1).trim();
  }
  return { ok: true, headers };
}

export function providerHeadersEqual(
  a: Record<string, string> | undefined,
  b: Record<string, string> | undefined,
): boolean {
  const left = Object.entries(a ?? {}).sort(([x], [y]) => x.localeCompare(y));
  const right = Object.entries(b ?? {}).sort(([x], [y]) => x.localeCompare(y));
  if (left.length !== right.length) {
    return false;
  }
  return left.every(([key, value], index) => {
    const other = right[index];
    return other !== undefined && other[0] === key && other[1] === value;
  });
}
