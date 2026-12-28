export const CODEX_APPROVAL_POLICIES = ['untrusted', 'on-request', 'never'] as const;
export const CODEX_SANDBOX_MODES = ['read-only', 'workspace-write', 'danger-full-access'] as const;
const SAFE_EFFORT_PATTERN = /^[A-Za-z0-9._-]+$/;

export function validCodexApprovalPolicy(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return (CODEX_APPROVAL_POLICIES as readonly string[]).includes(trimmed) ? trimmed : undefined;
}

export function validCodexSandbox(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return (CODEX_SANDBOX_MODES as readonly string[]).includes(trimmed) ? trimmed : undefined;
}

export function validCodexEffort(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 64 || !SAFE_EFFORT_PATTERN.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}
