export abstract class OrgDailyBudgetLimitPort {
  /** Org-wide daily USD budget; null or non-positive means unlimited. */
  abstract limitUsd(orgId: string): Promise<number | null>;
}
