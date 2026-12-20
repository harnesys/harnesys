function canonicalize(value: unknown): string | undefined {
  if (value === null) {
    return 'null';
  }
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  }
  if (typeof value === 'bigint') {
    throw new TypeError('bigint is not JSON-serializable');
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    return undefined;
  }
  if (Array.isArray(value)) {
    const entries = value.map((entry) => canonicalize(entry) ?? 'null');
    return `[${entries.join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const entries: string[] = [];
    for (const key of keys) {
      const serialized = canonicalize(record[key]);
      if (serialized === undefined) {
        continue;
      }
      entries.push(`${JSON.stringify(key)}:${serialized}`);
    }
    return `{${entries.join(',')}}`;
  }
  return undefined;
}

/** Deterministic JSON encoding with recursively sorted object keys. */
export function canonicalJson(value: unknown): string {
  return canonicalize(value) ?? 'null';
}
