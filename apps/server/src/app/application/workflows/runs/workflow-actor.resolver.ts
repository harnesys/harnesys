import type { ActorRef } from '@harnesys/contracts';
import { Injectable } from '@harnesys/brix';
import { toActorRef } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { ActorDirectory } from '../../actors/actor-directory.ts';

@Injectable()
export class WorkflowActorResolver {
  constructor(
    private readonly directory: ActorDirectory,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async refOfUser(orgId: string, userId: string): Promise<ActorRef | null> {
    const actor = await this.directory.ensureUserActor(orgId, userId);
    return actor === null ? null : toActorRef(actor);
  }

  async refOfActor(orgId: string, actorId: string): Promise<ActorRef | null> {
    const actor = await this.actors.findById(orgId, actorId);
    return actor === null ? null : toActorRef(actor);
  }
}
