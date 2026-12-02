import { Injectable } from '@harnesys/brix';
import type { ListAutomationKindsResponse } from '@harnesys/contracts';
import { AutomationCatalogPort } from '../../domain/automations/automation-catalog.port.ts';

@Injectable()
export class ListAutomationKindsUseCase {
  constructor(private readonly automations: AutomationCatalogPort) {}

  async execute(orgId: string): Promise<ListAutomationKindsResponse> {
    return { items: await this.automations.kinds(orgId) };
  }
}
