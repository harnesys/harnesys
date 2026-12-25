import type { PermissionGate, PermissionMap } from 'harnesys';

export function isPermissionGate(value: unknown): value is PermissionGate {
  return value === 'allow' || value === 'ask' || value === 'deny';
}

/** Policy keys are only `tool:<toolName>` and `tool:<toolName>:<action>`. */
export function isToolPolicyKey(key: string): boolean {
  if (!key.startsWith('tool:')) {
    return false;
  }
  const rest = key.slice('tool:'.length);
  if (rest.length === 0 || rest.startsWith(':') || rest.endsWith(':')) {
    return false;
  }
  return true;
}

/** Keeps only tool/action policy entries, dropping removed operation keys and invalid gates. */
export function toolPermissionsOf(
  permissions: Record<string, unknown> | null | undefined,
): PermissionMap {
  const out: PermissionMap = {};
  for (const [key, raw] of Object.entries(permissions ?? {})) {
    if (!isToolPolicyKey(key) || !isPermissionGate(raw)) {
      continue;
    }
    out[key] = raw;
  }
  return out;
}
