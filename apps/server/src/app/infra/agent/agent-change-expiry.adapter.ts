import { Inject, Injectable, Logger, type ModuleDestroyHook } from '@harnesys/brix';
import { Cron } from 'croner';
import { expireAgentChanges } from '../../application/agents/agent-change-apply.service.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';

@Injectable()
export class AgentChangeExpiryAdapter implements ModuleDestroyHook {
  private readonly job: Cron;
  private readonly logger: Logger;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly changes: AgentChangeStorePort,
    private readonly approvals: ApprovalStorePort,
    private readonly audit: OrgAudit,
    private readonly transactions: OrgTransactionPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('agent-change-expiry');
    this.job = new Cron('0 * * * *', () => {
      void this.sweepAll();
    });
  }

  async sweepAll(): Promise<void> {
    for (const org of this.orgs.list()) {
      try {
        await this.expireOrg(org.orgId);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn({ orgId: org.orgId, error: message }, 'agent change expiry failed');
      }
    }
  }

  async expireOrg(orgId: string): Promise<number> {
    return await this.transactions.runInTransaction(
      orgId,
      () =>
        expireAgentChanges(orgId, {
          changes: this.changes,
          cancelApproval: async (targetOrgId, approvalId) => {
            await this.approvals.cancel(targetOrgId, approvalId);
          },
          audit: this.audit,
        }),
      'agent change expiry',
    );
  }

  onModuleDestroy(): void {
    this.job.stop();
  }
}
