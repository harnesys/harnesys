import { Injectable } from '@harnesys/brix';
import { UpdateThreadBindingUseCase } from '../../application/threads/update-thread-binding.use-case.ts';
import {
  type TriggerWorkspaceInput,
  TriggerWorkspacePort,
} from '../../domain/thread/trigger-workspace.port.ts';

@Injectable()
export class TriggerWorkspaceAdapter extends TriggerWorkspacePort {
  constructor(private readonly bindings: UpdateThreadBindingUseCase) {
    super();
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
