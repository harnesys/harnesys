import type {
  EvalExternalRunnerInfo,
  EvalParticipantTarget,
  EvalRunnerModelInfo,
  EvalVariantSnapshot,
} from '@harnesys/contracts';
import type { UserPrincipal } from '../identity/principal.ts';
import type { EvalStreamEvent } from './eval-events.ts';

export type {
  EvalExternalRunnerInfo,
  EvalExternalUnavailableReason,
  EvalRunnerModelInfo,
} from '@harnesys/contracts';

export interface EvalRunnerModelList {
  supported: boolean;
  models: EvalRunnerModelInfo[];
  reason?: string;
}

export type EvalCancelReason = 'user_cancel' | 'timeout' | 'shutdown' | 'budget';

export interface EvalRunLink {
  threadId: string;
  threadRunId: string | null;
}

export interface EvalRunnerHandle {
  readonly events: AsyncIterable<EvalStreamEvent>;
  readonly linkage: AsyncIterable<EvalRunLink | null>;
  cancel(reason: EvalCancelReason): Promise<void>;
}

export interface EvalRunnerStartRequest {
  orgId: string;
  benchId: string;
  participantId: string;
  runId: string;
  attempt: number;
  prompt: string;
  principal: UserPrincipal;
  target: EvalParticipantTarget;
  label: string;
  benchTitle: string;
  variantSnapshot?: EvalVariantSnapshot;
  variantId?: string;
  trialId?: string;
  caseId?: string;
  workspaceDir?: string;
  model?: string;
  effort?: string;
  variant?: string;
}

export abstract class EvalRunnerPort {
  abstract listExternalRunners(orgId: string): Promise<EvalExternalRunnerInfo[]>;
  listExternalRunnerModels?(orgId: string, runnerId: string): Promise<EvalRunnerModelList>;
  abstract start(request: EvalRunnerStartRequest): Promise<EvalRunnerHandle>;
}
