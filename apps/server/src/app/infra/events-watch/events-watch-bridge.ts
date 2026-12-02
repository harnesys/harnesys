import { Injectable, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import type {
  DeskEvent,
  EventsWatchApprovalFrame,
  EventsWatchApprovalRecord,
  EventsWatchAutomationsFrame,
  EventsWatchDeskFrame,
  EventsWatchFleetFrame,
  EventsWatchGitFileStatusFrame,
  EventsWatchGitSummaryFrame,
  EventsWatchHostJobFrame,
  EventsWatchHostsFrame,
  EventsWatchIndexStateFrame,
  EventsWatchMaterializationFrame,
  EventsWatchMemoryFactsFrame,
  EventsWatchNotificationFrame,
  EventsWatchReleaseFrame,
  EventsWatchSkillsFrame,
  EventsWatchSourceChangeFrame,
  EventsWatchTerminalFrame,
  EventsWatchThreadErrorFrame,
  EventsWatchThreadEventsFrame,
  EventsWatchThreadFilesChangedFrame,
  EventsWatchThreadLogChangedFrame,
  KnowledgeIndexState,
  TerminalWatchEvent,
} from '@harnesys/studio-shared';
import type { MemoryFactsChangedEvent } from '../../domain/agent/memory-events.port.ts';
import { MemoryEventsPort } from '../../domain/agent/memory-events.port.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { ApprovalEvent } from '../../domain/approval/approval-events.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import type { AutomationChangedEvent } from '../../domain/automations/automation-events.port.ts';
import { AutomationEventsPort } from '../../domain/automations/automation-events.port.ts';
import { DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { HostEventsPort, type HostJobChangedEvent } from '../../domain/host/host-events.port.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { KnowledgeIndexEventsPort } from '../../domain/knowledge/knowledge-index-events.port.ts';
import {
  type NotificationEvent,
  NotificationEventsPort,
} from '../../domain/notifications/notification-events.port.ts';
import type { PlanEvent } from '../../domain/plan/plan-events.port.ts';
import { PlanEventsPort } from '../../domain/plan/plan-events.port.ts';
import { ReleaseEventsPort } from '../../domain/release/release-events.port.ts';
import { SkillsEventsPort } from '../../domain/skills/skills-events.port.ts';
import { GitWatchEventsPort } from '../../domain/source/git-watch-events.port.ts';
import type { MaterializationChangedEvent } from '../../domain/source/materialization-events.port.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { SourceRegistryChangedEvent } from '../../domain/source/source-registry-events.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { SourceWatchEventsPort } from '../../domain/source/source-watch-events.port.ts';
import { TerminalEventsPort } from '../../domain/terminal/terminal-events.port.ts';
import type { ThreadRunEvent } from '../../domain/thread/thread-events.port.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';

@Injectable()
export class EventsWatchBridge implements ModuleInitHook, ModuleDestroyHook {
  private unsubscribers: Array<() => void> = [];

  constructor(
    private readonly hub: EventsWatchHubPort,
    private readonly sources: SourceRegistryPort,
    private readonly indexEvents: KnowledgeIndexEventsPort,
    private readonly approvalEvents: ApprovalEventsPort,
    private readonly planEvents: PlanEventsPort,
    private readonly issueEvents: IssueEventsPort,
    private readonly deskEvents: DeskEventsPort,
    private readonly sourceWatchEvents: SourceWatchEventsPort,
    private readonly sourceRegistryEvents: SourceRegistryEventsPort,
    private readonly gitWatchEvents: GitWatchEventsPort,
    private readonly skillsEvents: SkillsEventsPort,
    private readonly threadEvents: ThreadEventsPort,
    private readonly fleetEvents: FleetEventsPort,
    private readonly materializationEvents: MaterializationEventsPort,
    private readonly releaseEvents: ReleaseEventsPort,
    private readonly terminalEvents: TerminalEventsPort,
    private readonly automationEvents: AutomationEventsPort,
    private readonly memoryEvents: MemoryEventsPort,
    private readonly notificationEvents: NotificationEventsPort,
    private readonly hostEvents: HostEventsPort,
  ) {}

  onModuleInit(): void {
    this.unsubscribers = [
      this.indexEvents.subscribeAll((sourceId, state) => {
        void this.publishIndexState(sourceId, state);
      }),
      this.approvalEvents.subscribe((orgId, event) => this.publishApproval(orgId, event)),
      this.planEvents.subscribe((orgId, event) => this.publishPlan(orgId, event)),
      this.issueEvents.subscribe((orgId, event) => this.publishIssue(orgId, event)),
      this.deskEvents.subscribe((orgId, event) => this.publishDesk(orgId, event)),
      this.sourceWatchEvents.subscribe((frame) => this.publishSourceChange(frame)),
      this.sourceRegistryEvents.subscribe((event) => this.publishSourceRegistry(event)),
      this.gitWatchEvents.subscribe((frame) => this.publishGitSummary(frame)),
      this.gitWatchEvents.subscribeFileStatus((frame) => this.publishGitFileStatus(frame)),
      this.skillsEvents.subscribe((frame) => this.publishSkills(frame)),
      this.threadEvents.subscribe((orgId, event) => this.publishThreadEvent(orgId, event)),
      this.fleetEvents.subscribe((orgId) => this.publishFleet(orgId)),
      this.fleetEvents.subscribe((orgId) => this.publishHosts(orgId)),
      this.hostEvents.subscribeHosts((orgId) => this.publishHosts(orgId)),
      this.hostEvents.subscribeJob((event) => this.publishHostJob(event)),
      this.materializationEvents.subscribe((event) => this.publishMaterialization(event)),
      this.releaseEvents.subscribe((frame) => this.publishRelease(frame)),
      this.terminalEvents.subscribe((orgId, event) => this.publishTerminal(orgId, event)),
      this.automationEvents.subscribe((frame) => this.publishAutomation(frame)),
      this.memoryEvents.subscribe((frame) => this.publishMemoryFacts(frame)),
      this.notificationEvents.subscribe((orgId, event) => this.publishNotification(orgId, event)),
    ];
  }

  onModuleDestroy(): void {
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];
  }

  private async publishIndexState(sourceId: string, state: KnowledgeIndexState): Promise<void> {
    const source = await this.sources.findBySourceId(sourceId);
    if (!source) {
      return;
    }
    const frame: EventsWatchIndexStateFrame = { orgId: source.orgId, sourceId, state };
    this.hub.publish(source.orgId, 'index-state', frame);
  }

  private publishApproval(orgId: string, event: ApprovalEvent): void {
    const frame: EventsWatchApprovalFrame = {
      orgId,
      type: event.type,
      approval: toWatchApproval(event.approval),
    };
    this.hub.publish(orgId, 'approval', frame);
  }

  private publishPlan(orgId: string, event: PlanEvent): void {
    const deskEvent: DeskEvent =
      event.type === 'saved'
        ? { type: 'plan', plan: event.plan }
        : { type: 'plan-deleted', threadId: event.threadId };
    this.publishDesk(orgId, deskEvent);
  }

  private publishIssue(orgId: string, event: IssueDomainEvent): void {
    const deskEvent = toDeskIssueEvent(event);
    if (deskEvent === null) {
      return;
    }
    this.publishDesk(orgId, deskEvent);
  }

  private publishDesk(orgId: string, event: DeskEvent): void {
    const frame: EventsWatchDeskFrame = { orgId, event };
    this.hub.publish(orgId, 'desk', frame);
  }

  private publishSourceChange(frame: EventsWatchSourceChangeFrame): void {
    this.hub.publish(frame.orgId, 'source-change', frame);
  }

  private publishSourceRegistry(event: SourceRegistryChangedEvent): void {
    const frame: EventsWatchSourceChangeFrame = {
      orgId: event.orgId,
      sourceId: event.sourceId,
      event: { kind: 'registry' },
    };
    this.hub.publish(event.orgId, 'source-change', frame);
  }

  private publishGitSummary(frame: EventsWatchGitSummaryFrame): void {
    this.hub.publish(frame.orgId, 'git-summary', frame);
  }

  private publishGitFileStatus(frame: EventsWatchGitFileStatusFrame): void {
    this.hub.publish(frame.orgId, 'git-file-status', frame);
  }

  private publishSkills(frame: EventsWatchSkillsFrame): void {
    this.hub.publish(frame.orgId, 'skills-changed', frame);
  }

  private publishThreadEvent(orgId: string, event: ThreadRunEvent): void {
    if (event.type === 'events') {
      const frame: EventsWatchThreadEventsFrame = {
        orgId,
        threadId: event.threadId,
        events: event.events,
      };
      this.hub.publish(orgId, 'thread-events', frame);
      return;
    }
    if (event.type === 'log-changed') {
      const logFrame: EventsWatchThreadLogChangedFrame = {
        orgId,
        threadId: event.threadId,
        deletions: event.deletions,
        serverMax: event.serverMax,
      };
      this.hub.publish(orgId, 'thread-log-changed', logFrame);
      return;
    }
    if (event.type === 'files-changed') {
      const filesFrame: EventsWatchThreadFilesChangedFrame = {
        orgId,
        threadId: event.threadId,
        roots: event.roots,
      };
      this.hub.publish(orgId, 'thread-files-changed', filesFrame);
      return;
    }
    const frame: EventsWatchThreadErrorFrame = { orgId, event };
    this.hub.publish(orgId, 'thread-error', frame);
  }

  private publishFleet(orgId: string): void {
    const frame: EventsWatchFleetFrame = { orgId, type: 'fleet-changed' };
    this.hub.publish(orgId, 'fleet-changed', frame);
  }

  private publishHosts(orgId: string): void {
    const frame: EventsWatchHostsFrame = { orgId, type: 'hosts-changed' };
    this.hub.publish(orgId, 'hosts-changed', frame);
  }

  private publishHostJob(event: HostJobChangedEvent): void {
    const frame: EventsWatchHostJobFrame = event;
    this.hub.publish(event.orgId, 'host-job-changed', frame);
  }

  private publishAutomation(frame: AutomationChangedEvent & { orgId: string }): void {
    const watchFrame: EventsWatchAutomationsFrame = {
      orgId: frame.orgId,
      type: 'automations-changed',
      kind: frame.kind,
      action: frame.action,
    };
    this.hub.publish(frame.orgId, 'automations-changed', watchFrame);
  }

  private publishMemoryFacts(frame: MemoryFactsChangedEvent & { orgId: string }): void {
    const watchFrame: EventsWatchMemoryFactsFrame = {
      orgId: frame.orgId,
      type: 'memory-facts-changed',
      agentName: frame.agentName,
      phase: frame.phase,
      ...(frame.done === undefined ? {} : { done: frame.done }),
      ...(frame.total === undefined ? {} : { total: frame.total }),
      ...(frame.failed === undefined ? {} : { failed: frame.failed }),
    };
    this.hub.publish(frame.orgId, 'memory-facts-changed', watchFrame);
  }

  private publishNotification(orgId: string, event: NotificationEvent): void {
    const frame: EventsWatchNotificationFrame = {
      orgId,
      type: 'created',
      notification: event.notification,
    };
    this.hub.publish(orgId, 'notifications', frame);
  }

  private publishMaterialization(event: MaterializationChangedEvent): void {
    const frame: EventsWatchMaterializationFrame = {
      orgId: event.orgId,
      type: 'materialization-changed',
      sourceId: event.sourceId,
      hostId: event.hostId,
    };
    this.hub.publish(event.orgId, 'materialization-changed', frame);
  }

  private publishRelease(frame: EventsWatchReleaseFrame): void {
    this.hub.publish(frame.orgId, 'release-available', frame);
  }

  private publishTerminal(orgId: string, event: TerminalWatchEvent): void {
    const frame: EventsWatchTerminalFrame = { orgId, event };
    this.hub.publish(orgId, 'terminal', frame);
  }
}

function toDeskIssueEvent(event: IssueDomainEvent): DeskEvent | null {
  switch (event.type) {
    case 'issue': {
      const { orgId: _orgId, ...issue } = event.issue;
      return { type: 'issue', issue };
    }
    case 'issue-deleted': {
      return { type: 'issue-deleted', issueId: event.issueId, boardId: event.boardId };
    }
    case 'issue-execution-settled': {
      return null;
    }
    case 'board': {
      const { orgId: _orgBoard, ...board } = event.board;
      return { type: 'issue-board', board };
    }
    case 'rule-notification': {
      return {
        type: 'issue-rule-notification',
        boardId: event.boardId,
        issueId: event.issueId,
        text: event.text,
      };
    }
    case 'board-deleted': {
      return { type: 'issue-board-deleted', boardId: event.boardId };
    }
    case 'label': {
      const { orgId: _orgLabel, ...label } = event.label;
      return { type: 'issue-label', label };
    }
    case 'label-deleted': {
      return { type: 'issue-label-deleted', labelId: event.labelId };
    }
  }
}

function toWatchApproval(row: ApprovalRecord): EventsWatchApprovalRecord {
  return {
    id: row.id,
    runId: row.runId,
    agentId: row.agentId,
    threadId: row.threadId,
    interruptId: row.interruptId,
    kind: row.kind,
    question: row.question,
    options: row.options,
    context: {
      source: row.context.source,
      ...(row.context.ops ? { ops: row.context.ops } : {}),
      ...(row.context.tool ? { tool: row.context.tool } : {}),
      ...(row.context.note ? { note: row.context.note } : {}),
      ...(row.context.override ? { override: row.context.override } : {}),
      ...(row.context.budget ? { budget: row.context.budget } : {}),
      ...(row.context.file ? { file: row.context.file } : {}),
    },
    status: row.status,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt,
    decisionSeq: row.decisionSeq,
    createdAt: row.createdAt,
  };
}
