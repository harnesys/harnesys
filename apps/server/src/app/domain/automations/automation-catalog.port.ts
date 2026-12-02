import type { AutomationItem, AutomationKind } from '@harnesys/contracts';

export abstract class AutomationCatalogPort {
  abstract items(orgId: string): Promise<AutomationItem[]>;

  abstract kinds(orgId: string): Promise<AutomationKind[]>;
}
