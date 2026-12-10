import { Injectable } from '@harnesys/brix';
import { ThreadBroadcastNotifier } from '../../../../application/threads/thread-broadcast.notifier.ts';
import { loadThreadRoster } from '../../../../application/threads/thread-roster.helpers.ts';
import { ActorDirectoryPort } from '../../../../domain/actor/actor-directory.port.ts';
import type {
  HostCallContext,
  HostMethodSpec,
  HostServiceModule,
} from '../../../../domain/addons/host-service.ts';
import { ThreadMemberRepositoryPort } from '../../../../domain/thread/thread-member-repository.port.ts';
import { responderModeOf } from '../../../../domain/thread/thread-policy.ts';
import { ThreadRepositoryPort } from '../../../../domain/thread/thread-repository.port.ts';
import { agentMembersOf, personMembersOf } from '../../../../domain/thread/thread-roster.ts';
import { serviceMethod } from '../method.ts';

/**
 * Read access to threads and the unified responder-policy handle. Addons edit
 * the same policy the thread settings page edits — one source of truth.
 */
@Injectable()
export class ThreadsHostService implements HostServiceModule {
  readonly namespace = 'threads';
  readonly methods: readonly HostMethodSpec[];

  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {
    this.methods = [
      serviceMethod('threads.get', undefined, (ctx, params) => this.get(ctx, params)),
      serviceMethod('threads.patch', undefined, (ctx, params) => this.patch(ctx, params)),
    ];
  }

  private async get(
    ctx: HostCallContext,
    params: { threadId: string },
  ): Promise<{
    thread?: {
      threadId: string;
      kind: string;
      title: string;
      responderMode: 'auto' | 'mention';
      autoReplyAgentId: string | null;
      agents: Array<{ id: string; name: string }>;
      people: Array<{ actorId: string; name: string }>;
    };
  }> {
    const thread = await this.threads.findById(ctx.orgId, params.threadId);
    if (thread === undefined) {
      return {};
    }
    const roster = await loadThreadRoster(
      { members: this.threadMembers, actors: this.actors },
      ctx.orgId,
      thread.id,
    );
    const agents = agentMembersOf(roster).map((member) => ({
      id: member.agentId,
      name: member.name,
    }));
    const people = personMembersOf(roster).map((member) => ({
      actorId: member.actorId,
      name: member.name,
    }));
    return {
      thread: {
        threadId: thread.id,
        kind: thread.kind,
        title: thread.title,
        responderMode: responderModeOf(thread.policy, thread.kind),
        autoReplyAgentId: thread.autoReplyAgentId,
        agents,
        people,
      },
    };
  }

  private async patch(
    ctx: HostCallContext,
    params: { threadId: string; responderMode?: 'auto' | 'mention' },
  ): Promise<Record<string, never>> {
    const thread = await this.threads.findById(ctx.orgId, params.threadId);
    if (thread === undefined || params.responderMode === undefined) {
      return {};
    }
    const updated = await this.threads.patch(ctx.orgId, thread.id, {
      policy: { ...thread.policy, version: 2, responderMode: params.responderMode },
    });
    await this.notifier.publishThread(ctx.orgId, updated);
    return {};
  }
}
