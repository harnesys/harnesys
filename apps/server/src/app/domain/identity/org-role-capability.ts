import type { NotificationOrgRole } from '@harnesys/contracts';

export function orgRoleCapability(role: NotificationOrgRole): 'org.delete' | 'org.update' {
  return role === 'owner' ? 'org.delete' : 'org.update';
}
