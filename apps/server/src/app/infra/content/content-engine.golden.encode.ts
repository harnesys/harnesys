export function encodeValue(value: unknown, key: string): unknown {
  if (value === undefined) {
    return { ok: true };
  }
  if (value instanceof Uint8Array) {
    return { bytesBase64: Buffer.from(value).toString('base64') };
  }
  if (Array.isArray(value)) {
    const encoded = value.map((item) => encodeValue(item, key));
    return sortArray(encoded, key);
  }
  if (value !== null && typeof value === 'object') {
    const record: Record<string, unknown> = {};
    for (const [field, fieldValue] of Object.entries(value)) {
      if (field === 'mtime') {
        record[field] = '<mtime>';
      } else if (field === 'etag') {
        record[field] = '<etag>';
      } else {
        record[field] = encodeValue(fieldValue, `${key}.${field}`);
      }
    }
    return record;
  }
  return value;
}

export function encodeError(err: unknown): unknown {
  if (!(err instanceof Error)) {
    return { error: { name: 'Unknown', message: String(err) } };
  }
  const typed = err as Error & { errorCode?: string; details?: unknown };
  return {
    error: {
      name: err.name,
      errorCode: typed.errorCode ?? null,
      message: err.message,
      details: typed.details ?? null,
    },
  };
}

function sortArray(items: unknown[], key: string): unknown[] {
  const pathKey = key.endsWith('.entries') || key.endsWith('.files') ? 'path' : null;
  if (pathKey === null) {
    return items;
  }
  return [...items].sort((left, right) => {
    const a = String((left as Record<string, unknown>)[pathKey]);
    const b = String((right as Record<string, unknown>)[pathKey]);
    return a.localeCompare(b);
  });
}
