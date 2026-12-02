import type { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import type { OrgRuntimeDeps } from '../org-runtime.types.ts';
import { issueToolsDeps } from './issue-tools.holder.ts';
import { managerToolsDeps } from './manager-tools.holder.ts';
import { signalToolsDeps } from './signal-tools.holder.ts';
import { skillsToolsDeps } from './skills-tools.holder.ts';
import { sourcesToolsDeps } from './sources-tools.holder.ts';

export function packToolsDeps(
  executor?: LocalExecutorPort,
  options: { sqliteDomains?: boolean } = {},
): Pick<OrgRuntimeDeps, 'issues' | 'manager' | 'skills' | 'sourcesPack' | 'signals' | 'executor'> {
  const manager = options.sqliteDomains === false ? undefined : managerToolsDeps();
  return {
    issues: issueToolsDeps(),
    ...(manager === undefined ? {} : { manager }),
    skills: skillsToolsDeps(),
    sourcesPack: sourcesToolsDeps(),
    signals: signalToolsDeps(),
    ...(executor === undefined ? {} : { executor }),
  };
}
