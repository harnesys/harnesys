import { Injectable } from '@harnesys/brix';
import { setEvalLabToolsDeps } from '../../infra/runtime/packs/eval-lab-tools.holder.ts';
import { OrgEvalLabToolsPort } from '../../infra/runtime/packs/org-eval-lab-tools.port.ts';
import { EvalLabToolsService } from './eval-lab-tools.service.ts';

@Injectable()
export class EvalLabToolsProvider {
  constructor(tools: EvalLabToolsService) {
    setEvalLabToolsDeps(new OrgEvalLabToolsPort(tools));
  }
}
