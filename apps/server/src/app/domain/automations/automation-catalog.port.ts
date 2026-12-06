import type { AutomationItem, AutomationKind } from '@harnesys/contracts';

export interface AutomationCatalogItemsOptions {
  /** Undefined lists live automations only; true lists archived automations only. */
  archived?: boolean;
}

export abstract class AutomationCatalogPort {
  abstract items(orgId: string, options?: AutomationCatalogItemsOptions): Promise<AutomationItem[]>;

  abstract kinds(orgId: string): Promise<AutomationKind[]>;
}
