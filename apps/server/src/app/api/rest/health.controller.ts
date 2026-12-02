import { Controller, Get, Public } from '@harnesys/brix';
import { GetDeploymentCapabilitiesUseCase } from '../../application/capabilities/get-deployment-capabilities.use-case.ts';
import type { DeploymentCapabilities } from '../../domain/persistence/deployment-capabilities.ts';

export interface HealthResponse {
  status: string;
  storage: DeploymentCapabilities;
}

@Controller('health')
export class HealthController {
  constructor(private readonly deploymentCapabilities: GetDeploymentCapabilitiesUseCase) {}

  @Public()
  @Get()
  check(): HealthResponse {
    return { status: 'ok', storage: this.deploymentCapabilities.execute() };
  }
}
