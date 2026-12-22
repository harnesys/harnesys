import type { ProcessJobRecord, ProcessJobRegistry } from '../../domain/process-job.ts';

const watchedExits = new WeakMap<ProcessJobRegistry, Set<string>>();

/**
 * Subscribes once per job and calls `report(record)` when the job leaves the
 * running state. Already-settled jobs are reported immediately.
 */
export function watchJobExit(
  registry: ProcessJobRegistry,
  report: ((record: ProcessJobRecord) => void) | undefined,
  jobId: string,
): void {
  if (report === undefined) {
    return;
  }
  const watched = watchedExits.get(registry) ?? new Set<string>();
  watchedExits.set(registry, watched);
  if (watched.has(jobId)) {
    return;
  }
  watched.add(jobId);
  registry.subscribe(
    jobId,
    () => {},
    () => {
      if (!watched.delete(jobId)) {
        return;
      }
      const record = registry.get(jobId);
      if (record !== null) {
        report(record);
      }
    },
  );
  const settled = registry.get(jobId);
  if (settled !== null && settled.status !== 'running' && watched.delete(jobId)) {
    report(settled);
  }
}
