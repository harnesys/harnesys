import { Injectable } from '@harnesys/brix';
import type { ThreadSummary } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { runAttributionNamesOf } from './run-attribution.ts';
import { membersOf, participantsOf, toThreadSummary, unreadOf } from './thread.helpers.ts';

export interface ThreadSummaryAssemblyInput {
  orgId: string;
  thread: ThreadRecord;
  waitingForProfileId?: string;
  userId?: string;
  actorId?: string;
}

@Injectable()
export class ThreadSummaryAssembler {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly readStates: ThreadReadStateRepositoryPort,
    private readonly participants: ThreadParticipantRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly users: UserRepository,
    private readonly nodes: NodeRepository,
  ) {}

  async execute(input: ThreadSummaryAssemblyInput): Promise<ThreadSummary> {
    const { orgId, thread, waitingForProfileId, userId, actorId } = input;
    const [byActorId, active] = await Promise.all([
      actorId ? this.actors.findById(orgId, actorId) : Promise.resolve(null),
      this.threads.findActiveRun(orgId, thread.id),
    ]);
    const viewerActor =
      byActorId ?? (userId ? await this.actors.findByRef(orgId, 'user', userId) : null);
    const activeRun = active ?? null;
    const [names, readState] = await Promise.all([
      runAttributionNamesOf(this.users, this.nodes, orgId, activeRun ? [activeRun] : []),
      viewerActor === null
        ? Promise.resolve(undefined)
        : this.readStates.find(orgId, thread.id, viewerActor.id),
    ]);
    const deps = {
      members: this.members,
      readStates: this.readStates,
      participants: this.participants,
      actors: this.actors,
    };
    const [members, participants, bindingLocked] = await Promise.all([
      membersOf(deps, orgId, thread.id),
      participantsOf(deps, orgId, thread.id),
      this.threads.threadHasRuns(orgId, thread.id),
    ]);
    return toThreadSummary({
      thread,
      members,
      participants,
      active: activeRun,
      unread:
        viewerActor === null
          ? false
          : unreadOf({
              thread,
              readState,
              actorCreatedAt: viewerActor.createdAt,
            }),
      lastSeenAt: readState?.lastSeenAt ?? null,
      mutedAt: readState?.mutedAt ?? null,
      waitingForProfileId,
      names,
      bindingLocked,
    });
  }
}
