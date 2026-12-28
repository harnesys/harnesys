import type {
  ApprovalDecideInput,
  ApprovalListFilter,
  ApprovalRecord,
  ApprovalRequestInput,
  ApprovalResumeCursor,
  ApprovalResumeState,
  ApprovalStatus,
} from './approval.ts';

export abstract class ApprovalStorePort {
  abstract request(
    orgId: string,
    input: ApprovalRequestInput,
  ): Promise<{ id: string; created: boolean }>;
  abstract decide(
    orgId: string,
    input: ApprovalDecideInput,
  ): Promise<{ winner: boolean; status: ApprovalStatus }>;
  abstract list(orgId: string, filter?: ApprovalListFilter): Promise<ApprovalRecord[]>;
  abstract get(orgId: string, approvalId: string): Promise<ApprovalRecord | null>;
  abstract getByRunInterrupt(
    orgId: string,
    runId: string,
    interruptId: string,
  ): Promise<ApprovalRecord | null>;
  findLatestByRunInterrupt?(
    orgId: string,
    runId: string,
    interruptId: string,
  ): Promise<ApprovalRecord | null>;
  abstract markRunCancelled(orgId: string, runId: string): Promise<ApprovalRecord[]>;
  cancel(_orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    return Promise.reject(new Error(`approval store cannot cancel approvals: ${approvalId}`));
  }
  abstract listResumable(
    orgId: string,
    olderThan: string,
    limit: number,
    after?: ApprovalResumeCursor,
  ): Promise<ApprovalRecord[]>;
  abstract markResumeApplied(orgId: string, approvalId: string): Promise<ApprovalRecord | null>;
  abstract markResumeCancelled(orgId: string, approvalId: string): Promise<ApprovalRecord | null>;
  abstract setArchived(
    orgId: string,
    approvalId: string,
    archived: boolean,
  ): Promise<ApprovalRecord | null>;
}

export type { ApprovalResumeState };
