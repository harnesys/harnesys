import { ForbiddenException } from '@harnesys/brix';
import { ActorNotFound } from '../../domain/actor/actor.error.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';

export async function resolveNotificationSettingsActor(
  actors: ActorDirectory,
  principal: Principal,
  orgId: string,
): Promise<ActorRecord> {
  if (principal.kind !== 'user') {
    throw new ForbiddenException('A user session is required to manage notification settings');
  }
  const actor = await actors.ensureUserActor(orgId, principal.userId);
  if (actor === null) {
    throw new ActorNotFound(principal.userId);
  }
  return actor;
}
