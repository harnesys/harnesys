import type { CapabilityScope } from '../../domain/pack.ts';
import type { OrgAdminPort } from '../../ports/org-admin.ts';

export const ORG_ADMIN_GROUP = 'org-admin';

export const ROOT_TRUST = 'Root-level config.';

export const ROOT_TRUST_NOTE =
  'Root-level trust: runs on the tool grant, not a person capability; departed or inactive acting agents (resolved from the run) are rejected. Grant these tools only to the master/configuration agent.';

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
