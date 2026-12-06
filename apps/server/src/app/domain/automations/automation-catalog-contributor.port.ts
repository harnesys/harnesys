import type { AutomationItem, AutomationKind } from '@harnesys/contracts';
import type { AutomationCatalogItemsOptions } from './automation-catalog.port.ts';

export abstract class AutomationCatalogContributorPort {
  abstract items(orgId: string, options?: AutomationCatalogItemsOptions): Promise<AutomationItem[]>;

  abstract kinds(orgId: string): Promise<AutomationKind[]>;
}
