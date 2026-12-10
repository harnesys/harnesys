import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import type {
  DeskEvent,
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
  EventsWatchReleaseFrame,
  EventsWatchSkillsFrame,
  EventsWatchSourceChangeFrame,
  EventsWatchTerminalFrame,
  KnowledgeIndexState,
  TerminalWatchEvent,
} from '@harnesys/studio-shared';
import { ThreadAudienceResolver } from '../../application/threads/thread-audience.resolver.ts';
import type { MemoryFactsChangedEvent } from '../../domain/agent/memory-events.port.ts';
import { MemoryEventsPort } from '../../domain/agent/memory-events.port.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import type { ApprovalEvent } from '../../domain/approval/approval-events.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { AutomationCatalogPort } from '../../domain/automations/automation-catalog.port.ts';
import type { AutomationChangedEvent } from '../../domain/automations/automation-events.port.ts';
import { AutomationEventsPort } from '../../domain/automations/automation-events.port.ts';
import { DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import type { EventsWatchAudience } from '../../domain/events-watch/events-watch-audience.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { HostEventsPort, type HostJobChangedEvent } from '../../domain/host/host-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { KnowledgeIndexEventsPort } from '../../domain/knowledge/knowledge-index-events.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import type { PlanEvent } from '../../domain/plan/plan-events.port.ts';
import { PlanEventsPort } from '../../domain/plan/plan-events.port.ts';
import { ReleaseEventsPort } from '../../domain/release/release-events.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillsEventsPort } from '../../domain/skills/skills-events.port.ts';
import { GitWatchEventsPort } from '../../domain/source/git-watch-events.port.ts';
import type { MaterializationChangedEvent } from '../../domain/source/materialization-events.port.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { SourceRegistryChangedEvent } from '../../domain/source/source-registry-events.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { SourceWatchEventsPort } from '../../domain/source/source-watch-events.port.ts';
import { TerminalEventsPort } from '../../domain/terminal/terminal-events.port.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { publishApprovalFrame } from './events-watch.approval.ts';
import { IssueWatchPublisher } from './events-watch.issue.ts';
import { publishNotificationFrame } from './events-watch.notification.ts';
import { ThreadWatchPublisher } from './thread-watch.publisher.ts';

@Injectable()
export class EventsWatchBridge implements ModuleInitHook, ModuleDestroyHook {
  private unsubscribers: Array<() => void> = [];
  private readonly approvalChains = new Map<string, Promise<void>>();
  private readonly planChains = new Map<string, Promise<void>>();
  private readonly automationChains = new Map<string, Promise<void>>();
  private readonly logger: Logger;

  constructor(
    private readonly hub: EventsWatchHubPort,
    private readonly sources: SourceRegistryPort,
    private readonly indexEvents: KnowledgeIndexEventsPort,
    private readonly approvalEvents: ApprovalEventsPort,
    private readonly approvalAuthority: ApprovalAuthorityPort,
    private readonly planEvents: PlanEventsPort,
    private readonly threadAudience: ThreadAudienceResolver,
    private readonly issueEvents: IssueEventsPort,
    private readonly issueWatch: IssueWatchPublisher,
    private readonly deskEvents: DeskEventsPort,
    private readonly sourceWatchEvents: SourceWatchEventsPort,
    private readonly sourceRegistryEvents: SourceRegistryEventsPort,
    private readonly gitWatchEvents: GitWatchEventsPort,
    private readonly skillsEvents: SkillsEventsPort,
    private readonly skills: OrgSkillsPort,
    private readonly threadEvents: ThreadEventsPort,
    private readonly fleetEvents: FleetEventsPort,
    private readonly materializationEvents: MaterializationEventsPort,
    private readonly releaseEvents: ReleaseEventsPort,
    private readonly terminalEvents: TerminalEventsPort,
    private readonly automationEvents: AutomationEventsPort,
    private readonly automationCatalog: AutomationCatalogPort,
    private readonly memoryEvents: MemoryEventsPort,
    private readonly notificationEvents: NotificationEventsPort,
    private readonly hostEvents: HostEventsPort,
    private readonly threadWatch: ThreadWatchPublisher,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('events-watch-bridge');
  }

  onModuleInit(): void {
    this.unsubscribers = [
      this.indexEvents.subscribeAll((sourceId, state) => {
        void this.publishIndexState(sourceId, state);
      }),
      this.approvalEvents.subscribe((orgId, event) => this.queueApproval(orgId, event)),
      this.planEvents.subscribe((orgId, event) => this.publishPlan(orgId, event)),
      this.issueEvents.subscribe((orgId, event) => this.issueWatch.publish(orgId, event)),
      this.deskEvents.subscribe((orgId, event, audience) =>
        this.publishDesk(orgId, event, audience),
      ),
      this.sourceWatchEvents.subscribe((frame) => this.publishSourceChange(frame)),
      this.sourceRegistryEvents.subscribe((event) => this.publishSourceRegistry(event)),
      this.gitWatchEvents.subscribe((frame) => this.publishGitSummary(frame)),
      this.gitWatchEvents.subscribeFileStatus((frame) => this.publishGitFileStatus(frame)),
      this.skillsEvents.subscribe((frame) => this.publishSkills(frame)),
      this.threadEvents.subscribe((orgId, event) => this.threadWatch.queue(orgId, event)),
      this.fleetEvents.subscribe((orgId) => this.publishFleet(orgId)),
      this.fleetEvents.subscribe((orgId) => this.publishHosts(orgId)),
      this.hostEvents.subscribeHosts((orgId) => this.publishHosts(orgId)),
      this.hostEvents.subscribeJob((event) => this.publishHostJob(event)),
      this.materializationEvents.subscribe((event) => this.publishMaterialization(event)),
      this.releaseEvents.subscribe((frame) => this.publishRelease(frame)),
      this.terminalEvents.subscribe((orgId, event) => this.publishTerminal(orgId, event)),
      this.automationEvents.subscribe((frame) => this.publishAutomation(frame)),
      this.memoryEvents.subscribe((frame) => this.publishMemoryFacts(frame)),
      this.notificationEvents.subscribe((orgId, event) =>
        publishNotificationFrame(this.hub, orgId, event),
      ),
    ];
  }

  onModuleDestroy(): void {
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];
    this.approvalChains.clear();
    this.planChains.clear();
    this.automationChains.clear();
    this.threadWatch.destroy();
  }

  private async publishIndexState(sourceId: string, state: KnowledgeIndexState): Promise<void> {
    const source = await this.sources.findBySourceId(sourceId);
    if (!source) {
      return;
    }
    const frame: EventsWatchIndexStateFrame = { orgId: source.orgId, sourceId, state };
    this.hub.publish(source.orgId, 'index-state', frame);
  }

  private queueApproval(orgId: string, event: ApprovalEvent): void {
    const previous = this.approvalChains.get(orgId) ?? Promise.resolve();
    const next = previous.then(() =>
      publishApprovalFrame({ hub: this.hub, authority: this.approvalAuthority }, orgId, event),
    );
    const tail = next.catch((error: unknown) => {
      this.logger.warn(
        { orgId, type: event.type, error },
        'approval frame publish failed; the approval state is unchanged',
      );
    });
    this.approvalChains.set(orgId, tail);
    void tail.then(() => {
      if (this.approvalChains.get(orgId) === tail) {
        this.approvalChains.delete(orgId);
      }
    });
  }

  private publishPlan(orgId: string, event: PlanEvent): void {
    const previous = this.planChains.get(orgId) ?? Promise.resolve();
    const next = previous.then(async () => {
      const threadId = event.type === 'saved' ? event.plan.threadId : event.threadId;
      const audience = await this.threadAudience.resolve(orgId, threadId);
      if (audience === null) {
        return;
      }
      const deskEvent: DeskEvent =
        event.type === 'saved'
          ? { type: 'plan', plan: event.plan }
          : { type: 'plan-deleted', threadId: event.threadId };
      this.publishDesk(orgId, deskEvent, audience);
    });
    const tail = next.catch((error: unknown) => {
      this.logger.warn(
        { orgId, type: event.type, error },
        'plan frame publish failed; the plan state is unchanged',
      );
    });
    this.planChains.set(orgId, tail);
    void tail.then(() => {
      if (this.planChains.get(orgId) === tail) {
        this.planChains.delete(orgId);
      }
    });
  }

  private publishDesk(orgId: string, event: DeskEvent, audience?: EventsWatchAudience): void {
    const frame: EventsWatchDeskFrame = { orgId, event };
    this.hub.publish(orgId, 'desk', frame, audience);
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

  private publishSkills(frame: { orgId: string; kind: 'changed'; name?: string }): void {
    const watchFrame: EventsWatchSkillsFrame = {
      ...frame,
      skills: this.skills.list(frame.orgId),
    };
    this.hub.publish(frame.orgId, 'skills-changed', watchFrame);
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
    const previous = this.automationChains.get(frame.orgId) ?? Promise.resolve();
    const next = previous.then(async () => {
      const [items, archivedItems] = await Promise.all([
        this.automationCatalog.items(frame.orgId),
        this.automationCatalog.items(frame.orgId, { archived: true }),
      ]);
      const watchFrame: EventsWatchAutomationsFrame = {
        orgId: frame.orgId,
        type: 'automations-changed',
        items,
        archivedItems,
      };
      this.hub.publish(frame.orgId, 'automations-changed', watchFrame);
    });
    const tail = next.catch((error: unknown) => {
      this.logger.warn(
        { orgId: frame.orgId, kind: frame.kind, error },
        'automation frame publish failed; the automation state is unchanged',
      );
    });
    this.automationChains.set(frame.orgId, tail);
    void tail.then(() => {
      if (this.automationChains.get(frame.orgId) === tail) {
        this.automationChains.delete(frame.orgId);
      }
    });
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
