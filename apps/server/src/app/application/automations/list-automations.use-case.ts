import { Injectable } from '@harnesys/brix';
import type { ListAutomationsResponse } from '@harnesys/contracts';
import { AutomationCatalogPort } from '../../domain/automations/automation-catalog.port.ts';

export interface ListAutomationsRequest {
  orgId: string;
  archived?: boolean;
}

@Injectable()
export class ListAutomationsUseCase {
  constructor(private readonly automations: AutomationCatalogPort) {}

  async execute(request: ListAutomationsRequest): Promise<ListAutomationsResponse> {
    return {
      items: await this.automations.items(request.orgId, {
        ...(request.archived === undefined ? {} : { archived: request.archived }),
      }),
    };
  }
}
