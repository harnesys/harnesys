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
    let viewerActor = actorId ? await this.actors.findById(orgId, actorId) : null;
    if (viewerActor === null && userId) {
      viewerActor = await this.actors.findByRef(orgId, 'user', userId);
    }
    const active = (await this.threads.findActiveRun(orgId, thread.id)) ?? null;
    const names = await runAttributionNamesOf(
      this.users,
      this.nodes,
      orgId,
      active ? [active] : [],
    );
    const readState =
      viewerActor === null
        ? undefined
        : await this.readStates.find(orgId, thread.id, viewerActor.id);
    const deps = {
      members: this.members,
      readStates: this.readStates,
      participants: this.participants,
      actors: this.actors,
    };
    return toThreadSummary({
      thread,
      members: await membersOf(deps, orgId, thread.id),
      participants: await participantsOf(deps, orgId, thread.id),
      active,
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
      bindingLocked: await this.threads.threadHasRuns(orgId, thread.id),
    });
  }
}
