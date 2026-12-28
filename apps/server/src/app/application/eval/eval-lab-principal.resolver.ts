import { Injectable } from '@harnesys/brix';
import type { CapabilityScope } from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { EvalLabPrincipalUnavailable } from '../../domain/eval/eval-lab.error.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { RunLifecycleReaderPort } from '../../domain/thread/run-lifecycle-reader.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

@Injectable()
export class EvalLabPrincipalResolver {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly memberships: MembershipRepository,
    private readonly runs: RunLifecycleReaderPort,
  ) {}

  async resolve(scope: CapabilityScope): Promise<UserPrincipal> {
    const userId = await this.resolveUserId(scope);
    if (userId === null) {
      throw new EvalLabPrincipalUnavailable({
        orgId: scope.orgId,
        threadId: scope.threadId,
        runId: scope.runId ?? null,
      });
    }
    const membership = await this.memberships.findByUserAndOrg(userId, scope.orgId);
    if (membership === null || !membership.capabilities.includes('desk.write')) {
      throw new EvalLabPrincipalUnavailable({
        orgId: scope.orgId,
        userId,
        reason: 'desk_write_membership_missing',
      });
    }
    return {
      kind: 'user',
      userId,
      capabilities: membership.capabilities.filter((capability) => capability !== 'host.promote'),
      orgId: scope.orgId,
      isHostAdmin: false,
    };
  }

  private async resolveUserId(scope: CapabilityScope): Promise<string | null> {
    const fromThread = await this.threadOwnerUserId(scope);
    if (fromThread !== null) {
      return fromThread;
    }
    if (scope.runId !== undefined) {
      const attribution = await this.runs.findAttribution(scope.orgId, scope.runId);
      if (attribution?.startedByUserId) {
        return attribution.startedByUserId;
      }
    }
    return null;
  }

  private async threadOwnerUserId(scope: CapabilityScope): Promise<string | null> {
    if (scope.threadId.length === 0 || scope.threadId === '_') {
      return null;
    }
    const thread = await this.threads.findById(scope.orgId, scope.threadId);
    if (thread === undefined) {
      return null;
    }
    const members = await this.threadMembers.listByThread(scope.orgId, thread.id);
    const ordered = [
      ...members.filter((member) => member.role === 'owner'),
      ...members.filter((member) => member.role !== 'owner'),
    ];
    for (const member of ordered) {
      const actor = await this.actors.findById(scope.orgId, member.actorId);
      if (actor !== null && actor.kind === 'user' && actor.status === 'active') {
        return actor.refId;
      }
    }
    const active = await this.threads.findActiveRun(scope.orgId, thread.id);
    if (active?.startedByUserId) {
      return active.startedByUserId;
    }
    return null;
  }
}
