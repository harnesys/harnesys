import { randomUUID } from 'node:crypto';
import type { OrgAudit } from '../../domain/fleet/org-audit.port.ts';

export interface SkillAuditEntry {
  audit: OrgAudit | undefined;
  orgId: string;
  actor: string;
  action: string;
  resource: string;
  result?: string;
}

export async function appendSkillAudit(entry: SkillAuditEntry): Promise<void> {
  const { audit, orgId, actor, action, resource, result = 'ok' } = entry;
  if (audit === undefined) {
    return;
  }
  const [prefix, ...rest] = actor.split(':');
  let actorKind = 'system';
  if (prefix === 'agent') {
    actorKind = 'agent';
  } else if (prefix === 'user') {
    actorKind = 'user';
  }
  const actorId = actorKind === 'system' ? actor : rest.join(':') || actor;
  try {
    await audit.append(orgId, {
      id: randomUUID(),
      at: new Date().toISOString(),
      actorKind,
      actorId,
      viaNodeId: null,
      action,
      resource,
      result,
    });
  } catch {}
}
