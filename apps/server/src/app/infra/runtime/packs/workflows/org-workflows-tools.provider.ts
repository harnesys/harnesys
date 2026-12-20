import { Inject, Injectable } from '@harnesys/brix';
import type { WorkflowsPackPort } from 'harnesys';
import { setWorkflowToolsDeps } from './org-workflows-pack.holder.ts';
import { OrgWorkflowsPackPort } from './org-workflows.pack.port.ts';

@Injectable()
export class OrgWorkflowsToolsProvider {
  constructor(
    @Inject(OrgWorkflowsPackPort) private readonly workflows: WorkflowsPackPort,
  ) {
    setWorkflowToolsDeps(workflows);
  }
}
