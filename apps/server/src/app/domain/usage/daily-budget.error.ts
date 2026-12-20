import { ConflictException } from '@harnesys/brix';

export interface DailyBudgetExceededDetails {
  agentId: string;
  day: string;
  spentUsd: number;
  limitUsd: number;
}

export class DailyBudgetExceededException extends ConflictException {
  constructor(details: DailyBudgetExceededDetails) {
    super(
      `Daily budget exceeded for agent ${details.agentId}: spent $${details.spentUsd.toFixed(
        2,
      )} of $${details.limitUsd.toFixed(2)} on ${details.day}`,
      details,
    );
  }
}

export interface OrgDailyBudgetExceededDetails {
  orgId: string;
  day: string;
  spentUsd: number;
  limitUsd: number;
}

export class OrgDailyBudgetExceededException extends ConflictException {
  readonly code = 'org_daily_budget_exceeded';

  constructor(details: OrgDailyBudgetExceededDetails) {
    super(
      `Daily org budget exceeded for org ${details.orgId}: spent $${details.spentUsd.toFixed(
        2,
      )} of $${details.limitUsd.toFixed(2)} on ${details.day}`,
      details,
    );
  }
}
