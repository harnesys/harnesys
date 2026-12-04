import { ForbiddenException, Injectable } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ActorDirectory } from './actor-directory.ts';

export interface ActingActorInput {
  orgId: string;
  principal?: Principal;
  agentId?: string | null;
  actorId?: string | null;
}

@Injectable()
export class CollaborationActorResolver {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly directory: ActorDirectory,
  ) {}

  async resolve(input: ActingActorInput): Promise<string | null> {
    if (input.actorId !== undefined && input.actorId !== null) {
      return input.actorId;
    }
    if (input.agentId !== undefined && input.agentId !== null) {
      const actor = await this.directory.ensureAgentActor(input.orgId, input.agentId);
      return actor?.id ?? null;
    }
    if (input.principal?.kind === 'user') {
      const actor = await this.directory.ensureUserActor(input.orgId, input.principal.userId);
      return actor?.id ?? null;
    }
    return null;
  }

  async resolveRequired(input: ActingActorInput): Promise<string> {
    const actorId = await this.resolve(input);
    if (actorId === null) {
      throw new ForbiddenException('An active person or agent actor is required for this action');
    }
    return actorId;
  }

  async resolveAgentActorId(orgId: string, agentId: string): Promise<string> {
    const actor = await this.actors.findByRef(orgId, 'agent', agentId);
    if (actor === null) {
      throw new ForbiddenException(`Agent ${agentId} has no actor record in org ${orgId}`);
    }
    return actor.id;
  }
}
