import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { ActorRef } from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';

export interface WorkflowAuditInput {
  orgId: string;
  actor: ActorRef | null;
  action: string;
  resource: string;
  result: 'ok' | 'failed' | 'denied' | 'indeterminate';
}

@Injectable()
export class WorkflowAuditService {
  private readonly logger: Logger;

  constructor(
    private readonly audit: OrgAudit,
    private readonly clock: WorkflowClockPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-audit');
  }

  async record(input: WorkflowAuditInput): Promise<void> {
    try {
      await this.audit.append(input.orgId, {
        id: this.clock.newId(),
        at: new Date(this.clock.nowMs()).toISOString(),
        actorKind: input.actor?.kind ?? 'system',
        actorId: input.actor?.id ?? 'workflow-runtime',
        viaNodeId: null,
        action: input.action,
        resource: input.resource,
        result: input.result,
      });
    } catch (error) {
      this.logger.warn(
        {
          orgId: input.orgId,
          action: input.action,
          error: error instanceof Error ? error.message : String(error),
        },
        'workflow audit append failed',
      );
    }
  }
}
