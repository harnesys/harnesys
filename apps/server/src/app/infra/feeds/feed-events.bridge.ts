import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import { PublishFeedEntryUseCase } from '../../application/feeds/publish-feed-entry.use-case.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { WorkflowRuntimeEventsPort } from '../../domain/workflow/run/workflow-runtime-events.port.ts';
import { IssueFeedEventsPublisher } from './feed-events.issue.ts';
import { WorkflowFeedEventsPublisher } from './feed-events.workflow.ts';

@Injectable()
export class FeedEventsBridge implements ModuleInitHook, ModuleDestroyHook {
  private unsubscribeIssues: (() => void) | null = null;
  private unsubscribeWorkflow: (() => void) | null = null;
  private readonly logger: Logger;
  private readonly issuePublisher: IssueFeedEventsPublisher;
  private readonly workflowPublisher: WorkflowFeedEventsPublisher;

  constructor(
    publisher: PublishFeedEntryUseCase,
    private readonly issueEvents: IssueEventsPort,
    issueRepository: IssueRepositoryPort,
    private readonly workflowEvents: WorkflowRuntimeEventsPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('feed-events-bridge');
    this.issuePublisher = new IssueFeedEventsPublisher(publisher, issueRepository);
    this.workflowPublisher = new WorkflowFeedEventsPublisher(publisher);
  }

  onModuleInit(): void {
    this.unsubscribeIssues = this.issueEvents.subscribe((orgId, event) => {
      void this.issuePublisher.handle(orgId, event).catch((error: unknown) => {
        this.logger.warn(
          {
            orgId,
            type: event.type,
            error: error instanceof Error ? error.message : String(error),
          },
          'feed issue event publish failed',
        );
      });
    });
    this.unsubscribeWorkflow = this.workflowEvents.subscribe((event) => {
      void this.workflowPublisher.handle(event).catch((error: unknown) => {
        this.logger.warn(
          {
            orgId: event.orgId,
            type: event.type,
            action: event.action,
            error: error instanceof Error ? error.message : String(error),
          },
          'feed workflow event publish failed',
        );
      });
    });
  }

  onModuleDestroy(): void {
    this.unsubscribeIssues?.();
    this.unsubscribeIssues = null;
    this.unsubscribeWorkflow?.();
    this.unsubscribeWorkflow = null;
  }
}
