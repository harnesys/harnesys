import { Injectable } from '@harnesys/brix';
import type { UsageRepriceRequest, UsageRepriceResult } from '../../domain/usage/usage-port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';

@Injectable()
export class RepriceUsageUseCase {
  constructor(private readonly usage: UsagePort) {}

  async execute(request: UsageRepriceRequest): Promise<UsageRepriceResult> {
    return await this.usage.reprice(request.orgId, request);
  }
}
