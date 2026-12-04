import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ActorPublic } from '@harnesys/contracts';
import { ActorNotFound } from '../../domain/actor/actor.error.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ActorPublicAssembler } from './actor-public-assembler.ts';

export interface GetActorInput {
  principal: Principal;
  orgId: string;
  actorId: string;
}

@Injectable()
export class GetActorUseCase {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly assembler: ActorPublicAssembler,
  ) {}

  async execute(input: GetActorInput): Promise<ActorPublic> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const actor = await this.actors.findById(input.orgId, input.actorId);
    if (actor === null) {
      throw new ActorNotFound(input.actorId);
    }
    return await this.assembler.assembleOne(input.orgId, actor);
  }
}
