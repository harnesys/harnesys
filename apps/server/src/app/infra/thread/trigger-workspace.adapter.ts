import { Injectable } from '@harnesys/brix';
import { UpdateThreadBindingUseCase } from '../../application/threads/update-thread-binding.use-case.ts';
import { RunCwdResolverPort } from '../../domain/thread/run-cwd.port.ts';
import {
  type TriggerWorkspaceAssertInput,
  type TriggerWorkspaceInput,
  TriggerWorkspacePort,
} from '../../domain/thread/trigger-workspace.port.ts';

@Injectable()
export class TriggerWorkspaceAdapter extends TriggerWorkspacePort {
  constructor(
    private readonly bindings: UpdateThreadBindingUseCase,
    private readonly cwd: RunCwdResolverPort,
  ) {
    super();
  }

  async assert(input: TriggerWorkspaceAssertInput): Promise<void> {
    await this.bindings.assertTriggerWorkspace(input);
    const resolved = await this.cwd.resolve({ orgId: input.orgId, workspace: input.workspace });
    if (resolved === null) {
      throw new Error('workspace is not available on this host');
    }
  }

  async apply(input: TriggerWorkspaceInput): Promise<boolean> {
    await this.bindings.assertTriggerWorkspace({
      orgId: input.orgId,
      workspace: input.workspace,
    });
    return this.bindings.applyTriggerWorkspace({
      orgId: input.orgId,
      threadId: input.threadId,
      workspace: input.workspace,
    });
  }
}
