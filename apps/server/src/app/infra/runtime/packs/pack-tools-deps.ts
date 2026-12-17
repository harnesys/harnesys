import type { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import type { OrgRuntimeDeps } from '../org-runtime.types.ts';
import { evalLabToolsDeps } from './eval-lab-tools.holder.ts';
import { issueToolsDeps } from './issue-tools.holder.ts';
import { managerToolsDeps } from './manager-tools.holder.ts';
import { signalToolsDeps } from './signal-tools.holder.ts';
import { skillsToolsDeps } from './skills-tools.holder.ts';
import { sourcesToolsDeps } from './sources-tools.holder.ts';

export function packToolsDeps(
  executor?: LocalExecutorPort,
): Pick<
  OrgRuntimeDeps,
  'issues' | 'manager' | 'evalLab' | 'skills' | 'sourcesPack' | 'signals' | 'executor'
> {
  const manager = managerToolsDeps();
  const evalLab = evalLabToolsDeps();
  return {
    issues: issueToolsDeps(),
    ...(manager === undefined ? {} : { manager }),
    ...(evalLab === undefined ? {} : { evalLab }),
    skills: skillsToolsDeps(),
    sourcesPack: sourcesToolsDeps(),
    signals: signalToolsDeps(),
    ...(executor === undefined ? {} : { executor }),
  };
}
