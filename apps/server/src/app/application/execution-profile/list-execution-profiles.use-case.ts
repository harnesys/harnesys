import { Injectable } from '@harnesys/brix';
import {
  DEFAULT_SANDBOX_POLICY,
  type ExecutionProfileIsolation,
  type ExecutionProfileListItem,
  type ExecutionProfilesResponse,
  type SandboxPolicy,
} from '@harnesys/contracts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';

export interface ListExecutionProfilesRequest {
  orgId: string;
}

@Injectable()
export class ListExecutionProfilesUseCase {
  constructor(
    private readonly profiles: ExecutionProfilePort,
    private readonly store: OrgMachineStore,
    private readonly orgDb: OrgDbPort,
    private readonly machineConfig: MachineConfigPort,
  ) {}

  async execute(request: ListExecutionProfilesRequest): Promise<ExecutionProfilesResponse> {
    await this.ensureOrgRuntime(request.orgId);
    const items = await this.profiles.list(request.orgId);
    const defaultProfileId = (await this.profiles.getDefault(request.orgId)) ?? null;
    const defaultHostSandboxMode = await this.profiles.getDefaultHostSandboxMode(request.orgId);
    return {
      items: items.map((item) => toListItem(item, defaultProfileId)),
      defaultProfileId,
      defaultHostSandboxMode,
    };
  }

  private async ensureOrgRuntime(orgId: string): Promise<void> {
    const entry = this.store.get(orgId);
    if (entry?.role !== 'relay') {
      return;
    }
    await this.orgDb.bootstrap(orgId, entry.name);
    await this.profiles.ensureLocalDefault(orgId, this.machineConfig.get().id);
  }
}

function toListItem(
  item: {
    id: string;
    orgId: string;
    name: string;
    system: boolean;
    nodeIds: string[];
    isolation: ExecutionProfileIsolation;
    dockerImage: string | null;
    sandboxPolicy?: SandboxPolicy;
  },
  defaultProfileId: string | null,
): ExecutionProfileListItem {
  return {
    id: item.id,
    orgId: item.orgId,
    name: item.name,
    system: item.system,
    nodeIds: item.nodeIds,
    isolation: item.isolation,
    dockerImage: item.dockerImage,
    sandboxPolicy: item.sandboxPolicy ?? DEFAULT_SANDBOX_POLICY,
    isDefault: item.id === defaultProfileId,
  };
}
