import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ActorPublic } from '@harnesys/contracts';
import { ActorNotFound } from '../../domain/actor/actor.error.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ActorDirectory } from './actor-directory.ts';
import { ActorPublicAssembler } from './actor-public-assembler.ts';

export interface GetMyActorInput {
  principal: Principal;
  orgId: string;
}

@Injectable()
export class GetMyActorUseCase {
  constructor(
    private readonly directory: ActorDirectory,
    private readonly assembler: ActorPublicAssembler,
  ) {}

  async execute(input: GetMyActorInput): Promise<ActorPublic> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    if (input.principal.kind !== 'user') {
      throw new ForbiddenException('A user session is required to resolve the current actor');
    }
    const actor = await this.directory.ensureUserActor(input.orgId, input.principal.userId);
    if (actor === null) {
      throw new ActorNotFound(input.principal.userId);
    }
    return await this.assembler.assembleOne(input.orgId, actor);
  }
}
