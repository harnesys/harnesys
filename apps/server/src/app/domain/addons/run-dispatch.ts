export type RunDispatchOutcome = 'fired' | 'suppressed' | 'busy' | 'failed';

/**
 * Outcome of a trigger fire; `script-only` means the fire completed without an
 * agent run, `queued` means the thread was busy and the fire waits in the queue,
 * `notified` means the fire delivered to a notification channel without a run.
 */
export type TriggerFireOutcomeCode = RunDispatchOutcome | 'script-only' | 'queued' | 'notified';
