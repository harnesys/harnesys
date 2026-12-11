import { agentSourceError, isSourceDomainError } from '../agent-source-boundary.ts';

export async function runGuard<T>(fn: () => Promise<T>): Promise<
  | T
  | {
      error: string;
    }
> {
  try {
    return await fn();
  } catch (err) {
    if (isSourceDomainError(err)) {
      return agentSourceError(err);
    }
    return { error: err instanceof Error ? err.message : 'issue tool failed' };
  }
}
