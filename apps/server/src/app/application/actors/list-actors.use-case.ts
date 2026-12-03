import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ListActorsQuery, ListActorsResponse } from '@harnesys/contracts';
import type { ActorListQuery } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { decodeActorCursor, encodeActorCursor } from './actor-cursor.ts';
import { ActorPublicAssembler } from './actor-public-assembler.ts';

export interface ListActorsInput {
  principal: Principal;
  orgId: string;
  query: ListActorsQuery;
}

@Injectable()
export class ListActorsUseCase {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly assembler: ActorPublicAssembler,
  ) {}

  async execute(input: ListActorsInput): Promise<ListActorsResponse> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const query: ActorListQuery = {
      includeDeparted: input.query.includeDeparted,
      includeDelegates: input.query.includeDelegates,
      limit: input.query.limit,
      ...(input.query.query !== undefined ? { query: input.query.query } : {}),
      ...(input.query.kind !== undefined ? { kind: input.query.kind } : {}),
      ...(input.query.status !== undefined ? { status: input.query.status } : {}),
      ...(input.query.cursor !== undefined
        ? { cursor: decodeActorCursor(input.query.cursor) }
        : {}),
    };
    const rows = await this.actors.list(input.orgId, query);
    const page = rows.slice(0, input.query.limit);
    const last = page.at(-1);
    return {
      items: await this.assembler.assembleMany(input.orgId, page),
      nextCursor:
        rows.length > input.query.limit && last !== undefined
          ? encodeActorCursor({ createdAt: last.createdAt, id: last.id })
          : null,
    };
  }
}
