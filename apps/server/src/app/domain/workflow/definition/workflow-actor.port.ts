import type { ActorRef } from '@harnesys/contracts';

export abstract class WorkflowActorRefPort {
  abstract resolveUserActorRef(orgId: string, userId: string): Promise<ActorRef | null>;
}
