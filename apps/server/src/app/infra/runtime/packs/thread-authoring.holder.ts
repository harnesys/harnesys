import type { ThreadAuthoringDeps } from '../../../application/threads/thread-authoring.executor.ts';

let current: ThreadAuthoringDeps | undefined;

export function setThreadAuthoringDeps(deps: ThreadAuthoringDeps): void {
  current = deps;
}

export function threadAuthoringDeps(): ThreadAuthoringDeps | undefined {
  return current;
}
