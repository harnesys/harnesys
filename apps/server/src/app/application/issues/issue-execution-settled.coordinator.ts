import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRunNoticeUseCase } from './issue-run-notice.use-case.ts';
import { RunSettledRulesUseCase } from './run-settled-rules.use-case.ts';

type IssueExecutionSettledEvent = Extract<IssueDomainEvent, { type: 'issue-execution-settled' }>;

@Injectable()
export class IssueExecutionSettledCoordinator implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly events: IssueEventsPort,
    private readonly runSettledRules: RunSettledRulesUseCase,
    private readonly notice: IssueRunNoticeUseCase,
    logger: Logger,
  ) {
    this.log = logger.child('issue-execution-settled');
  }

  onModuleInit(): void {
    this.unsubscribe = this.events.subscribe((orgId, event) => {
      if (event.type !== 'issue-execution-settled') {
        return;
      }
      void this.handle(orgId, event);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  async handle(orgId: string, event: IssueExecutionSettledEvent): Promise<void> {
    try {
      await this.runSettledRules.handle(orgId, event);
    } catch (error) {
      this.log.warn(
        { error, orgId, issueId: event.issueId, runId: event.runId },
        'run_settled rules failed',
      );
    }
    try {
      await this.notice.handle(orgId, event);
    } catch (error) {
      this.log.warn(
        { error, orgId, issueId: event.issueId, runId: event.runId },
        'issue run notice failed',
      );
    }
  }
}
