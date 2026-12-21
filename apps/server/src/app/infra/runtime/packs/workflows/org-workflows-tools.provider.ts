import { Inject, Injectable } from '@harnesys/brix';
import type { WorkflowsPackPort } from 'harnesys';
import { OrgWorkflowsPackPort } from './org-workflows.pack.port.ts';
import { setWorkflowToolsDeps } from './org-workflows-pack.holder.ts';

@Injectable()
export class OrgWorkflowsToolsProvider {
  constructor(@Inject(OrgWorkflowsPackPort) readonly workflows: WorkflowsPackPort) {
    setWorkflowToolsDeps(workflows);
  }
}
