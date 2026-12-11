import { Injectable } from '@harnesys/brix';
import type { SourceLocationResponse } from '@harnesys/contracts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SourcePathView } from './source-path-view.ts';

export interface GetSourceLocationInput {
  orgId: string;
  sourceId: string;
  hostId?: string;
}

@Injectable()
export class GetSourceLocationUseCase {
  constructor(
    private readonly sourcePathView: SourcePathView,
    private readonly machineConfig: MachineConfigPort,
  ) {}

  async execute(input: GetSourceLocationInput): Promise<SourceLocationResponse> {
    const localHostId = this.machineConfig.get().id;
    const hostId = input.hostId ?? localHostId;
    const view = await this.sourcePathView.view(input.orgId, input.sourceId, hostId);
    return {
      path: view.path,
      pathKind: pathKindOf(view.pathKind, view.path, hostId === localHostId),
      state: view.state === 'legacy' || view.state === null ? 'failed' : view.state,
      primaryWorktreeId: view.primaryWorktreeId,
    };
  }
}

function pathKindOf(
  kind: 'local' | 'remote' | null,
  path: string | null,
  local: boolean,
): 'local' | 'remote' | null {
  if (kind === 'remote') {
    return 'remote';
  }
  if (!path) {
    return null;
  }
  return local ? 'local' : 'remote';
}
