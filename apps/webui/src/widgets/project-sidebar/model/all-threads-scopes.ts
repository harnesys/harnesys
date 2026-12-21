import type { Thread } from '@/entities/thread';

export const ALL_SCOPE_ORG = 'org';
export const ALL_SCOPE_MINE = 'mine';

export function matchesScopes(
  thread: Thread,
  scopes: readonly string[],
  departmentsOf: (thread: Thread) => readonly string[],
  viewerActorId: string | null,
): boolean {
  if (scopes.length === 0 || scopes.includes(ALL_SCOPE_ORG)) {
    return true;
  }
  if (
    scopes.includes(ALL_SCOPE_MINE) &&
    viewerActorId !== null &&
    thread.members.some((member) => member.actor.id === viewerActorId)
  ) {
    return true;
  }
  const departments = departmentsOf(thread);
  return scopes.some((scope) => scope !== ALL_SCOPE_MINE && departments.includes(scope));
}
