import { Module } from '@harnesys/brix';
import { ActorDirectory } from './actor-directory.ts';
import { ActorPublicAssembler } from './actor-public-assembler.ts';
import { CollaborationActorResolver } from './collaboration-actor.resolver.ts';
import { GetActorUseCase } from './get-actor.use-case.ts';
import { GetMyActorUseCase } from './get-my-actor.use-case.ts';
import { ListActorsUseCase } from './list-actors.use-case.ts';
import { ReconcileActorsUseCase } from './reconcile-actors.use-case.ts';
import { TransportActorResolver } from './transport-actor.resolver.ts';

const ACTOR_USE_CASES = [
  ActorDirectory,
  ActorPublicAssembler,
  CollaborationActorResolver,
  ListActorsUseCase,
  GetActorUseCase,
  GetMyActorUseCase,
  ReconcileActorsUseCase,
  TransportActorResolver,
];

@Module({
  providers: [...ACTOR_USE_CASES],
  exports: [...ACTOR_USE_CASES],
})
export class ActorUseCaseModule {}
