import type { EscalationPolicySummary, EscalationStepInput } from '@harnesys/contracts';
import type { CapabilityScope } from '../domain/pack.ts';

export interface BoardWatchdogSetInput {
  name?: string;
  statuses: string[];
  enabled?: boolean;
  steps: EscalationStepInput[];
}

export interface BoardWatchdogPort {
  setBoardWatchdog(
    scope: CapabilityScope,
    boardId: string,
    input: BoardWatchdogSetInput,
    policyId?: string,
  ): Promise<EscalationPolicySummary>;
}
