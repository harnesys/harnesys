import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { MentionTargetNotMember, ThreadForbidden } from '../../domain/thread/thread.error.ts';
import {
  SUBAGENT_THREAD_KIND,
  type ThreadMemberRecord,
  type ThreadRecord,
  WORKFLOW_THREAD_KIND,
} from '../../domain/thread/thread.ts';
import {
  canArchiveThread,
  canManageThreadMembers,
  canReadThread,
  canWriteThread,
  hasActiveOwner,
  type ThreadAccessFacts,
} from '../../domain/thread/thread-access.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

export interface ThreadAccessContext {
  actor: ActorRecord | undefined;
  members: ThreadMemberRecord[];
  facts: ThreadAccessFacts;
}

@Injectable()
export class ThreadAccessService {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly threads?: ThreadRepositoryPort,
  ) {}

  async resolveUserActor(orgId: string, principal: Principal): Promise<ActorRecord | undefined> {
    if (principal.kind !== 'user') {
      return undefined;
    }
    const actor = await this.actors.findByRef(orgId, 'user', principal.userId);
    return actor ?? undefined;
  }

  async loadContext(
    orgId: string,
    thread: ThreadRecord,
    principal: Principal,
  ): Promise<ThreadAccessContext> {
    const [actor, members, orgActors] = await Promise.all([
      this.resolveUserActor(orgId, principal),
      this.members.listByThread(orgId, thread.id),
      this.actors.listAll(orgId),
    ]);
    const activeActorIds = new Set(
      orgActors.filter((row) => row.status === 'active').map((row) => row.id),
    );
    const memberRoles = new Map(members.map((row) => [row.actorId, row.role] as const));
    const memberActorIds = new Set(members.map((row) => row.actorId));
    const facts: ThreadAccessFacts = {
      kind: thread.kind,
      visibility: thread.visibility,
      actorId: actor?.id ?? null,
      capabilities: principal.kind === 'user' ? principal.capabilities : [],
      memberRoles,
      memberActorIds,
      hasActiveOwner: hasActiveOwner(memberRoles, activeActorIds),
      linkedExternalRead: false,
    };
    return { actor, members, facts };
  }

  async assertCreate(orgId: string, principal: Principal): Promise<void> {
    if (principal.kind !== 'user' || !principal.capabilities.includes('desk.write')) {
      throw new ForbiddenException('desk.write capability is required to create a thread');
    }
    if (principal.orgId !== orgId) {
      throw new ForbiddenException('thread creation must target the principal organization');
    }
  }

  async assertRead(
    orgId: string,
    thread: ThreadRecord,
    principal: Principal,
  ): Promise<ThreadAccessContext> {
    return this.assertReadWithParents(orgId, thread, principal, new Set());
  }

  private async assertReadWithParents(
    orgId: string,
    thread: ThreadRecord,
    principal: Principal,
    seen: Set<string>,
  ): Promise<ThreadAccessContext> {
    if (thread.kind === SUBAGENT_THREAD_KIND) {
      const parent = await this.subagentParentOf(orgId, thread, seen);
      await this.assertReadWithParents(orgId, parent, principal, seen);
      return await this.loadContext(orgId, thread, principal);
    }
    const context = await this.loadContext(orgId, thread, principal);
    if (!canReadThread(context.facts)) {
      throw new ThreadForbidden(thread.id);
    }
    return context;
  }

  private async subagentParentOf(
    orgId: string,
    thread: ThreadRecord,
    seen: Set<string>,
  ): Promise<ThreadRecord> {
    if (this.threads === undefined || !thread.parentThreadId || seen.has(thread.id)) {
      throw new ThreadForbidden(thread.id);
    }
    seen.add(thread.id);
    const parent = await this.threads.findById(orgId, thread.parentThreadId);
    if (parent === undefined) {
      throw new ThreadForbidden(thread.id);
    }
    return parent;
  }

  async assertWrite(
    orgId: string,
    thread: ThreadRecord,
    principal: Principal,
  ): Promise<ThreadAccessContext> {
    const context = await this.assertRead(orgId, thread, principal);
    if (thread.kind === SUBAGENT_THREAD_KIND) {
      const parent = await this.subagentParentOf(orgId, thread, new Set());
      await this.assertWrite(orgId, parent, principal);
      return context;
    }
    if (!canWriteThread(context.facts)) {
      throw new ForbiddenException(
        thread.kind === WORKFLOW_THREAD_KIND
          ? 'Workflow threads are read-only'
          : 'desk.write capability is required to write in this thread',
      );
    }
    return context;
  }

  async assertArchive(
    orgId: string,
    thread: ThreadRecord,
    principal: Principal,
  ): Promise<ThreadAccessContext> {
    const context = await this.assertRead(orgId, thread, principal);
    if (!canArchiveThread(context.facts)) {
      throw new ForbiddenException(
        'desk.write capability is required to archive or restore this thread',
      );
    }
    return context;
  }

  async assertManage(
    orgId: string,
    thread: ThreadRecord,
    principal: Principal,
  ): Promise<ThreadAccessContext> {
    const context = await this.assertRead(orgId, thread, principal);
    if (!canManageThreadMembers(context.facts)) {
      throw new ForbiddenException('thread owner or member.manage capability is required');
    }
    return context;
  }

  async assertMentionTargets(
    orgId: string,
    threadId: string,
    actorIds: readonly string[],
  ): Promise<void> {
    if (actorIds.length === 0) {
      return;
    }
    const members = await this.members.listByThread(orgId, threadId);
    const memberIds = new Set(members.map((row) => row.actorId));
    for (const actorId of actorIds) {
      if (!memberIds.has(actorId)) {
        throw new MentionTargetNotMember(actorId);
      }
    }
  }
}
