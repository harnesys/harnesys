import { Inject, Injectable, type ModuleDestroyHook } from '@harnesys/brix';
import type { WorkflowsPackPort } from 'harnesys';
import { OrgWorkflowsPackPort } from './org-workflows.pack.port.ts';
import { setWorkflowToolsDeps, workflowToolsDeps } from './org-workflows-pack.holder.ts';

@Injectable()
export class OrgWorkflowsToolsProvider implements ModuleDestroyHook {
  constructor(@Inject(OrgWorkflowsPackPort) readonly workflows: WorkflowsPackPort) {
    setWorkflowToolsDeps(workflows);
  }

  onModuleDestroy(): void {
    if (workflowToolsDeps() === this.workflows) {
      setWorkflowToolsDeps(undefined);
    }
  }
}
