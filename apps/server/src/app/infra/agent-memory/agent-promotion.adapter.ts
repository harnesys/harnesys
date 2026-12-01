import { Injectable } from '@harnesys/brix';
import type {
  PromotionApplyInput,
  PromotionCandidate,
  PromotionDecision,
  PromotionFactRow,
  PromotionPendingInput,
} from '../../domain/agent/agent-memory.port.ts';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { OrgMemoryPromotionStore } from '../memory/org-memory-promotion.store.ts';
import { OrgMemoryTraceStore } from '../memory/org-memory-trace.store.ts';
import { withOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';

@Injectable()
export class AgentPromotionAdapter extends AgentPromotionStorePort {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  pending(orgId: string, agentName: string): Promise<PromotionFactRow[]> {
    return Promise.resolve(
      withOrgSqlite(this.layout, orgId, (db) =>
        new OrgMemoryPromotionStore(db).pendingOf(orgId, agentName),
      ),
    );
  }

  insertPending(input: PromotionPendingInput): Promise<void> {
    return Promise.resolve(
      withOrgSqlite(this.layout, input.orgId, (db) =>
        new OrgMemoryPromotionStore(db).insertPending(input),
      ),
    );
  }

  deletePendingByFact(orgId: string, agentName: string, factId: string): Promise<void> {
    return Promise.resolve(
      withOrgSqlite(this.layout, orgId, (db) =>
        new OrgMemoryPromotionStore(db).deletePendingByFact(orgId, agentName, factId),
      ),
    );
  }

  appendInstructionBlock(orgId: string, agentName: string, block: string): Promise<boolean> {
    return this.transactions.runInTransaction(orgId, () =>
      withOrgSqlite(this.layout, orgId, (db) =>
        new OrgMemoryPromotionStore(db).appendInstructionBlock(orgId, agentName, block),
      ),
    );
  }

  setStatus(
    orgId: string,
    id: string,
    status: PromotionDecision,
    decidedAt: string,
    decidedBy: string,
  ): Promise<void> {
    return Promise.resolve(
      withOrgSqlite(this.layout, orgId, (db) =>
        new OrgMemoryPromotionStore(db).setStatus(orgId, id, status, decidedAt, decidedBy),
      ),
    );
  }

  candidates(orgId: string, agentName: string, threshold: number): Promise<PromotionCandidate[]> {
    return Promise.resolve(
      withOrgSqlite(this.layout, orgId, (db) =>
        new OrgMemoryPromotionStore(db).candidatesOf(orgId, agentName, threshold),
      ),
    );
  }

  applyPromotions(input: PromotionApplyInput): Promise<void> {
    return this.transactions.runInTransaction(input.orgId, () =>
      withOrgSqlite(this.layout, input.orgId, (db) => {
        const promotions = new OrgMemoryPromotionStore(db);
        for (const pending of input.pending) {
          promotions.insertPending(pending);
        }
        new OrgMemoryTraceStore(db).recordAll(input.orgId, input.traces);
      }),
    );
  }
}
