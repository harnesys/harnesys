import type { CapabilityScope } from '../../domain/pack.ts';
import type { OrgAdminPort } from '../../ports/org-admin.ts';

export const ORG_ADMIN_GROUP = 'org-admin';

export const ROOT_TRUST =
  'Root-level trust: this tool runs with the pack grant, not a person capability; the server resolves the acting agent from the run and rejects departed or inactive agents. Grant the pack only to the designated master/configuration agent.';

export interface CreateOrgAdminToolsParams {
  admin: OrgAdminPort;
  resolveScope: () => CapabilityScope;
}

export async function runGuard<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export function issuesOf(error: {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.map(String).join('.');
      return path.length === 0 ? issue.message : `${path}: ${issue.message}`;
    })
    .join('; ');
}
