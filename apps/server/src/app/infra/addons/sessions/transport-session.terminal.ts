import type { SessionEvent } from 'harnesys';

export const STOPPED_SUFFIX = '\n\n[stopped]';
export const ERROR_SUFFIX = '\n\n[error] ';

export interface TerminalEvent {
  kind: 'completed' | 'cancelled' | 'failed';
  message?: string;
}

export function runIdOf(events: readonly SessionEvent[]): string | null {
  for (const event of events) {
    if (typeof event.runId === 'string' && event.runId !== '') {
      return event.runId;
    }
  }
  return null;
}

export function terminalOf(events: readonly SessionEvent[]): TerminalEvent | null {
  let found: TerminalEvent | null = null;
  for (const event of events) {
    if (event.type === 'run.completed') {
      found = { kind: 'completed' };
    } else if (event.type === 'run.cancelled') {
      found = { kind: 'cancelled' };
    } else if (event.type === 'run.failed') {
      found = { kind: 'failed', message: event.message };
    }
  }
  return found;
}

export function suffixFor(terminal: TerminalEvent): string {
  if (terminal.kind === 'cancelled') {
    return STOPPED_SUFFIX;
  }
  if (terminal.kind === 'failed') {
    return `${ERROR_SUFFIX}${terminal.message ?? 'run failed'}`;
  }
  return '';
}
