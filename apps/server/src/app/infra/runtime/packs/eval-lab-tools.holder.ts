import type { EvalLabToolsPort } from 'harnesys';

let current: EvalLabToolsPort | undefined;

export function setEvalLabToolsDeps(deps: EvalLabToolsPort): void {
  current = deps;
}

export function evalLabToolsDeps(): EvalLabToolsPort | undefined {
  return current;
}
