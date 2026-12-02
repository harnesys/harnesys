import { Injectable } from '@harnesys/brix';
import { UsagePort } from '../../domain/usage/usage-port.ts';

@Injectable()
export class DeletePriceOverrideUseCase {
  constructor(private readonly usage: UsagePort) {}

  async execute(input: { orgId: string; modelId: string }): Promise<boolean> {
    return await this.usage.deletePriceOverride(input.orgId, input.modelId);
  }
}
