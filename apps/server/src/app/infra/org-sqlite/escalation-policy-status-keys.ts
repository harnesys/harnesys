export function encodeEscalationStatusKeys(
  statusKeys: readonly string[] | null | undefined,
): string | null {
  if (statusKeys === undefined || statusKeys === null || statusKeys.length === 0) {
    return null;
  }
  return JSON.stringify([...statusKeys]);
}

export function decodeEscalationStatusKeys(raw: string | null): string[] | null {
  if (raw === null || raw.length === 0) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`escalation policy has an invalid status_keys payload: ${raw}`);
  }
  if (
    Array.isArray(parsed) &&
    parsed.every((statusKey) => typeof statusKey === 'string' && statusKey.length > 0)
  ) {
    return parsed;
  }
  throw new Error(`escalation policy has an invalid status_keys payload: ${raw}`);
}
