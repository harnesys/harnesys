import type { EvalScorecard, EvalScorecardPayload } from '@harnesys/contracts';

export interface InsertEvalScorecardInput {
  id: string;
  benchId: string;
  suiteKey: string;
  suiteVersion: number;
  suiteHash: string;
  variantId: string;
  variantHash: string;
  agentId: string | null;
  label: string;
  payload: EvalScorecardPayload;
  createdByUserId: string;
  createdAt: string;
}

export interface EvalScorecardListFilter {
  agentId?: string;
  variantHash?: string;
  suiteKey?: string;
}

export abstract class EvalScorecardRepositoryPort {
  abstract insert(orgId: string, input: InsertEvalScorecardInput): Promise<EvalScorecard>;
  abstract list(orgId: string, filter?: EvalScorecardListFilter): Promise<EvalScorecard[]>;
  abstract get(orgId: string, scorecardId: string): Promise<EvalScorecard | null>;
}
