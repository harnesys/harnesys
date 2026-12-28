import type { ThreadVisibility } from '@harnesys/contracts';
import type { ThreadMemberRole } from './thread.ts';
import { isHiddenThreadKind, type ServerThreadKind } from './thread.ts';

export interface ThreadAccessFacts {
  kind: ServerThreadKind;
  visibility: ThreadVisibility;
  actorId: string | null;
  capabilities: readonly string[];
  memberRoles: ReadonlyMap<string, ThreadMemberRole>;
  memberActorIds: ReadonlySet<string>;
  hasActiveOwner: boolean;
  linkedExternalRead: boolean;
}

export function effectiveThreadVisibility(
  kind: ServerThreadKind,
  visibility: ThreadVisibility,
): ThreadVisibility {
  if (isHiddenThreadKind(kind)) {
    return 'members';
  }
  if (kind === 'issue') {
    return 'org';
  }
  if (kind === 'direct') {
    return 'members';
  }
  return visibility;
}

export function threadMemberRoleOf(
  facts: ThreadAccessFacts,
  actorId: string | null,
): ThreadMemberRole | undefined {
  return actorId === null ? undefined : facts.memberRoles.get(actorId);
}

export function canReadThread(facts: ThreadAccessFacts): boolean {
  if (facts.kind === 'workflow') {
    return facts.actorId !== null && facts.capabilities.includes('desk.read');
  }
  if (isHiddenThreadKind(facts.kind)) {
    return false;
  }
  if (facts.actorId === null) {
    return false;
  }
  const visibility = effectiveThreadVisibility(facts.kind, facts.visibility);
  if (visibility === 'org') {
    return facts.capabilities.includes('desk.read');
  }
  if (facts.memberActorIds.has(facts.actorId)) {
    return true;
  }
  if (facts.linkedExternalRead) {
    return true;
  }
  return (
    facts.kind !== 'direct' && !facts.hasActiveOwner && facts.capabilities.includes('member.manage')
  );
}

export function canWriteThread(facts: ThreadAccessFacts): boolean {
  if (isHiddenThreadKind(facts.kind)) {
    return false;
  }
  return canReadThread(facts) && facts.capabilities.includes('desk.write');
}

export function canArchiveThread(facts: ThreadAccessFacts): boolean {
  return canReadThread(facts) && facts.capabilities.includes('desk.write');
}

export function canManageThreadMembers(facts: ThreadAccessFacts): boolean {
  if (isHiddenThreadKind(facts.kind)) {
    return false;
  }
  if (facts.kind === 'direct') {
    return false;
  }
  if (threadMemberRoleOf(facts, facts.actorId) === 'owner') {
    return true;
  }
  return facts.capabilities.includes('member.manage') && canReadThread(facts);
}

export function hasActiveOwner(
  memberRoles: ReadonlyMap<string, ThreadMemberRole>,
  activeActorIds: ReadonlySet<string>,
): boolean {
  for (const [actorId, role] of memberRoles) {
    if (role === 'owner' && activeActorIds.has(actorId)) {
      return true;
    }
  }
  return false;
}
