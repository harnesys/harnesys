import type { ModelGatePorts } from 'harnesys';

export abstract class ModelGateFactoryPort {
  abstract forOrg(orgId: string): ModelGatePorts;
}
