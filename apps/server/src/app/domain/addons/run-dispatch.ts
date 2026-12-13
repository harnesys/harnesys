export type RunDispatchOutcome = 'fired' | 'queued' | 'suppressed' | 'busy' | 'failed';

/**
 * Outcome of a trigger fire; `script-only` means the fire completed without an
 * agent run, `script-running` means the fire started a detached script job and
 * returned before it settled, `queued` means the thread was busy and the fire
 * waits in the queue, `notified` means the fire delivered to a notification
 * channel without a run.
 */
export type TriggerFireOutcomeCode =
  | RunDispatchOutcome
  | 'script-only'
  | 'script-running'
  | 'queued'
  | 'notified';
