import type { WorkspaceRef } from '@harnesys/contracts';
import { WorkspaceRefSchema } from '@harnesys/contracts';

export function parseWorkspaceRef(raw: unknown): WorkspaceRef | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const result = WorkspaceRefSchema.safeParse(value);
  return result.success ? result.data : null;
}
