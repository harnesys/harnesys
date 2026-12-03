import { Controller, Get, Param, Query } from '@harnesys/brix';
import type { ActorPublic, ListActorsQuery, ListActorsResponse } from '@harnesys/contracts';
import { ListActorsQuerySchema } from '@harnesys/contracts';
import { GetActorUseCase } from '../../application/actors/get-actor.use-case.ts';
import { GetMyActorUseCase } from '../../application/actors/get-my-actor.use-case.ts';
import { ListActorsUseCase } from '../../application/actors/list-actors.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@Controller('orgs/:orgId/actors')
export class ActorsController {
  constructor(
    private readonly listActors: ListActorsUseCase,
    private readonly getActor: GetActorUseCase,
    private readonly getMyActor: GetMyActorUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Query(ListActorsQuerySchema) query: ListActorsQuery,
  ): Promise<ListActorsResponse> {
    return this.listActors.execute({ principal, orgId, query });
  }

  @Get('me')
  me(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ActorPublic> {
    return this.getMyActor.execute({ principal, orgId });
  }

  @Get(':actorId')
  get(
    @Param('orgId') orgId: string,
    @Param('actorId') actorId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ActorPublic> {
    return this.getActor.execute({ principal, orgId, actorId });
  }
}
