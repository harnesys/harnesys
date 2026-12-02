import type { SessionEvent } from 'harnesys';
import { RunNotFoundException } from '../../domain/thread/thread.error.ts';
import type { OrgRuntime } from './org-runtime.types.ts';

export async function streamRunEvents(
  runtimeOf: (orgId: string) => Promise<OrgRuntime>,
  orgId: string,
  runId: string,
  fromSeq?: number,
): Promise<AsyncIterable<SessionEvent>> {
  const runtime = await runtimeOf(orgId);
  const record = await runtime.lifecycle.get(runId);
  if (!record && !(await runtime.events.hasRun(runId))) {
    throw new RunNotFoundException(runId);
  }
  return runtime.stream(runId, fromSeq ?? 0);
}
