import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { ThreadBroadcast, ThreadSummary } from '@harnesys/contracts';
import { DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import type { EventsWatchAudience } from '../../domain/events-watch/events-watch-audience.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

@Injectable()
export class ThreadBroadcastNotifier {
  private readonly logger: Logger;

  constructor(
    private readonly desk: DeskEventsPort,
    private readonly audience: ThreadAudienceResolver,
    private readonly assembler: ThreadSummaryAssembler,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('thread-broadcast');
  }

  async publishThread(orgId: string, thread: ThreadRecord): Promise<void> {
    try {
      await this.publishSummary(orgId, await this.assembler.execute({ orgId, thread }));
    } catch (error) {
      this.logger.warn(
        { orgId, threadId: thread.id, error },
        'thread broadcast failed; the thread state is unchanged',
      );
    }
  }

  async publishSummary(orgId: string, summary: ThreadSummary): Promise<void> {
    try {
      const audience = await this.audience.resolve(orgId, summary.id);
      if (audience === null) {
        return;
      }
      this.desk.emit(orgId, { type: 'thread', thread: toBroadcast(summary) }, audience);
    } catch (error) {
      this.logger.warn(
        { orgId, threadId: summary.id, error },
        'thread broadcast failed; the thread state is unchanged',
      );
    }
  }

  publishRemoved(orgId: string, threadId: string, audience: EventsWatchAudience): void {
    try {
      this.desk.emit(orgId, { type: 'thread-deleted', threadId }, audience);
    } catch (error) {
      this.logger.warn(
        { orgId, threadId, error },
        'thread removal broadcast failed; the thread state is unchanged',
      );
    }
  }
}

function toBroadcast(summary: ThreadSummary): ThreadBroadcast {
  return {
    id: summary.id,
    orgId: summary.orgId,
    title: summary.title,
    agentId: summary.agentId,
    members: summary.members,
    autoReplyAgentId: summary.autoReplyAgentId,
    policy: summary.policy,
    participants: summary.participants,
    kind: summary.kind,
    origin: summary.origin,
    ...(summary.evalBenchId === undefined ? {} : { evalBenchId: summary.evalBenchId }),
    ...(summary.evalBenchTitle === undefined ? {} : { evalBenchTitle: summary.evalBenchTitle }),
    visibility: summary.visibility,
    issueId: summary.issueId,
    parentThreadId: summary.parentThreadId,
    forkAt: summary.forkAt,
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt,
    pinned: summary.pinned,
    archivedAt: summary.archivedAt,
    runMode: summary.runMode,
    runProfileId: summary.runProfileId,
    workspaceRef: summary.workspaceRef,
    bindingLocked: summary.bindingLocked,
    activeRun: summary.activeRun,
    lastError: summary.lastError,
    icon: summary.icon,
    color: summary.color,
  };
}
