import { Injectable } from '@harnesys/brix';
import type { ActorRef } from '@harnesys/contracts';
import { ActorDirectory } from '../../../application/actors/actor-directory.ts';
import { toActorRef } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';

@Injectable()
export class WorkflowActorAdapter extends WorkflowActorRefPort {
  constructor(
    private readonly directory: ActorDirectory,
    private readonly actors: ActorDirectoryPort,
  ) {
    super();
  }

  async resolveUserActorRef(orgId: string, userId: string): Promise<ActorRef | null> {
    // Materialize the user actor on demand: fresh orgs may not have synced actors yet,
    // and create/publish/import/template attribution must still resolve to the acting user.
    const actor = await this.directory.ensureUserActor(orgId, userId);
    return actor === null ? null : toActorRef(actor);
  }

  async resolveActorRefById(orgId: string, actorId: string): Promise<ActorRef | null> {
    const actor = await this.actors.findById(orgId, actorId);
    return actor === null ? null : toActorRef(actor);
  }
}
