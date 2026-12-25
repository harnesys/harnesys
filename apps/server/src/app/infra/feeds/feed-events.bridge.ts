import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import { PublishFeedEntryUseCase } from '../../application/feeds/publish-feed-entry.use-case.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { EscalationEventsPort } from '../../domain/escalation/escalation-events.port.ts';
import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { WorkflowRuntimeEventsPort } from '../../domain/workflow/run/workflow-runtime-events.port.ts';
import { ApprovalFeedEventsPublisher } from './feed-events.approval.ts';
import { EscalationFeedEventsPublisher } from './feed-events.escalation.ts';
import { EvalFeedEventsPublisher } from './feed-events.eval.ts';
import { HealthFeedEventsPublisher } from './feed-events.health.ts';
import { IssueFeedEventsPublisher } from './feed-events.issue.ts';
import { WorkflowFeedEventsPublisher } from './feed-events.workflow.ts';

@Injectable()
export class FeedEventsBridge implements ModuleInitHook, ModuleDestroyHook {
  private unsubscribers: Array<() => void> = [];
  private readonly logger: Logger;
  private readonly issuePublisher: IssueFeedEventsPublisher;
  private readonly workflowPublisher: WorkflowFeedEventsPublisher;
  private readonly approvalPublisher: ApprovalFeedEventsPublisher;
  private readonly escalationPublisher: EscalationFeedEventsPublisher;
  private readonly evalPublisher: EvalFeedEventsPublisher;
  private readonly healthPublisher: HealthFeedEventsPublisher;

  constructor(
    publisher: PublishFeedEntryUseCase,
    private readonly issueEvents: IssueEventsPort,
    issueRepository: IssueRepositoryPort,
    private readonly workflowEvents: WorkflowRuntimeEventsPort,
    private readonly approvalEvents: ApprovalEventsPort,
    private readonly escalationEvents: EscalationEventsPort,
    approvalStore: ApprovalStorePort,
    private readonly evalHub: EvalEventHubPort,
    evalRepository: EvalRepositoryPort,
    private readonly hostEvents: HostEventsPort,
    hostConnections: HostConnectionRepositoryPort,
    private readonly fleetEvents: FleetEventsPort,
    nodeRepository: NodeRepository,
    private readonly orgs: OrgMachineStore,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('feed-events-bridge');
    this.issuePublisher = new IssueFeedEventsPublisher(publisher, issueRepository);
    this.workflowPublisher = new WorkflowFeedEventsPublisher(publisher);
    this.approvalPublisher = new ApprovalFeedEventsPublisher(publisher);
    this.escalationPublisher = new EscalationFeedEventsPublisher(
      publisher,
      issueRepository,
      approvalStore,
    );
    this.evalPublisher = new EvalFeedEventsPublisher(publisher, evalRepository);
    this.healthPublisher = new HealthFeedEventsPublisher(
      publisher,
      hostConnections,
      nodeRepository,
    );
  }

  onModuleInit(): void {
    this.unsubscribers = [
      this.issueEvents.subscribe((orgId, event) => {
        void this.issuePublisher.handle(orgId, event).catch((error: unknown) => {
          this.warn('feed issue event publish failed', { orgId, type: event.type }, error);
        });
      }),
      this.workflowEvents.subscribe((event) => {
        void this.workflowPublisher.handle(event).catch((error: unknown) => {
          this.warn(
            'feed workflow event publish failed',
            { orgId: event.orgId, type: event.type, action: event.action },
            error,
          );
        });
      }),
      this.approvalEvents.subscribe((orgId, event) => {
        void this.approvalPublisher.handle(orgId, event).catch((error: unknown) => {
          this.warn('feed approval event publish failed', { orgId, type: event.type }, error);
        });
      }),
      this.escalationEvents.subscribe((orgId, event) => {
        void this.escalationPublisher.handle(orgId, event).catch((error: unknown) => {
          this.warn(
            'feed escalation event publish failed',
            { orgId, type: event.type, eventId: event.event.id },
            error,
          );
        });
      }),
      this.evalHub.subscribeAllFrames((orgId, benchId, frame) => {
        void this.evalPublisher.handleFrame(orgId, benchId, frame).catch((error: unknown) => {
          this.warn(
            'feed eval frame publish failed',
            { orgId, benchId, runId: frame.runId, type: frame.event.type },
            error,
          );
        });
      }),
      this.evalHub.subscribeAllChanges((orgId, benchId, change) => {
        void this.evalPublisher.handleChange(orgId, benchId, change).catch((error: unknown) => {
          this.warn(
            'feed eval change publish failed',
            { orgId, benchId, kind: change.kind },
            error,
          );
        });
      }),
      this.hostEvents.subscribeHosts((orgId) => {
        void this.healthPublisher.handleHostsChanged(orgId).catch((error: unknown) => {
          this.warn('feed host health publish failed', { orgId }, error);
        });
      }),
      this.fleetEvents.subscribe((orgId) => {
        void this.healthPublisher.handleFleetChanged(orgId).catch((error: unknown) => {
          this.warn('feed fleet health publish failed', { orgId }, error);
        });
      }),
    ];
    void this.healthPublisher
      .initialize(this.orgs.list().map((org) => org.orgId))
      .catch((error: unknown) => {
        this.warn('feed health baseline init failed', {}, error);
      });
  }

  onModuleDestroy(): void {
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];
  }

  private warn(message: string, context: Record<string, unknown>, error: unknown): void {
    this.logger.warn(
      {
        ...context,
        error: error instanceof Error ? error.message : String(error),
      },
      message,
    );
  }
}
