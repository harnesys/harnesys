import { randomUUID } from 'node:crypto';
import type { OrgAudit } from '../../domain/fleet/org-audit.port.ts';

export async function appendSkillAudit(
  audit: OrgAudit | undefined,
  orgId: string,
  actor: string,
  action: string,
  resource: string,
  result = 'ok',
): Promise<void> {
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
