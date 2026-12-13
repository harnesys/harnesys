import type { ModelConcurrencyPort } from 'harnesys';

export abstract class ModelConcurrencyFactoryPort {
  abstract forOrg(orgId: string): ModelConcurrencyPort;
}
