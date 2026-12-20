import { Injectable } from '@harnesys/brix';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { OrgDailyBudgetLimitPort } from '../../domain/usage/org-daily-budget.port.ts';

/**
 * Reads the org daily USD budget from org settings when the contract exposes
 * it. The field is additive; older settings rows resolve to unlimited.
 */
@Injectable()
export class OrgDailyBudgetAdapter extends OrgDailyBudgetLimitPort {
  constructor(private readonly settings: OrgSettingsPort) {
    super();
  }

  override async limitUsd(orgId: string): Promise<number | null> {
    const settings = (await this.settings.load(orgId)) as unknown as Record<string, unknown>;
    const raw = settings.orgDailyBudgetUsd;
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null;
  }
}
