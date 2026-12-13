import { Injectable } from '@harnesys/brix';
import type { ModelGatePorts } from 'harnesys';
import { ModelConcurrencyFactoryPort } from '../../domain/model-quota/model-concurrency-factory.port.ts';
import { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';
import { ModelQuotaFactoryPort } from '../../domain/model-quota/model-quota-factory.port.ts';

@Injectable()
export class ModelGateFactory extends ModelGateFactoryPort {
  constructor(
    private readonly quota: ModelQuotaFactoryPort,
    private readonly concurrency: ModelConcurrencyFactoryPort,
  ) {
    super();
  }

  override forOrg(orgId: string): ModelGatePorts {
    return { quota: this.quota.forOrg(orgId), concurrency: this.concurrency.forOrg(orgId) };
  }
}
