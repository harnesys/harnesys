import { Injectable } from '@harnesys/brix';
import type { DeploymentCapabilities } from '../../domain/persistence/deployment-capabilities.ts';
import { describeDeploymentCapabilities } from '../../domain/persistence/deployment-capabilities.ts';
import { DeploymentStoragePort } from '../../domain/persistence/deployment-storage.port.ts';

@Injectable()
export class GetDeploymentCapabilitiesUseCase {
  constructor(private readonly storage: DeploymentStoragePort) {}

  execute(): DeploymentCapabilities {
    return describeDeploymentCapabilities(this.storage.mode());
  }
}
