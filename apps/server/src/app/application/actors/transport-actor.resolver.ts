import { Injectable } from '@harnesys/brix';
import type { TransportSender } from '@harnesys/sdk';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { IdentityLinkRepository } from '../../domain/identity/identity-link.port.ts';
import { ActorDirectory } from './actor-directory.ts';

export type TransportActorResolution =
  | { kind: 'resolved'; actor: ActorRecord }
  | { kind: 'refused'; reason: string };

@Injectable()
export class TransportActorResolver {
  constructor(
    private readonly links: IdentityLinkRepository,
    private readonly actors: ActorDirectoryPort,
    private readonly directory: ActorDirectory,
  ) {}

  async resolve(
    orgId: string,
    provider: string,
    from: TransportSender | undefined,
  ): Promise<TransportActorResolution> {
    if (from !== undefined) {
      const link = await this.links.findByIdentity(provider, from.providerUserId);
      if (link !== null) {
        const actor = await this.directory.ensureUserActor(orgId, link.userId);
        if (actor !== null && actor.status === 'active') {
          return { kind: 'resolved', actor };
        }
        return {
          kind: 'refused',
          reason: `${from.displayName ?? from.providerUserId} is linked to a user who is not an active member of this organization`,
        };
      }
    }
    const people = (await this.actors.listAll(orgId)).filter(
      (actor) => actor.kind === 'user' && actor.status === 'active',
    );
    if (people.length === 1 && people[0] !== undefined) {
      return { kind: 'resolved', actor: people[0] };
    }
    return {
      kind: 'refused',
      reason:
        from === undefined
          ? 'the transport message carried no sender identity'
          : `${from.displayName ?? from.providerUserId} is not linked to a member of this organization`,
    };
  }
}
