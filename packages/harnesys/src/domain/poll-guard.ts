export const DEFAULT_POLL_COOLDOWN_MS = 30_000;

export interface PollObservation {
  /** Logical target, e.g. a child spawnId, a terminal session, or a board. */
  target: string;
  /** Snapshot of the observable state; identical state within the cooldown is a poll. */
  state: string;
  /** Model-facing explanation returned instead of the repeated result. */
  message: string;
  cooldownMs?: number;
}

export interface PollAllowed {
  allow: true;
}

export interface PollDenied {
  allow: false;
  target: string;
  repeats: number;
  message: string;
}

export type PollVerdict = PollAllowed | PollDenied;

export interface PollGuardOptions {
  cooldownMs?: number;
  now?: () => number;
}

export interface PollGuard {
  check(tool: string, observations: readonly PollObservation[]): PollVerdict;
  reset(tool: string, target?: string): void;
}

const POLL_OBSERVATION = Symbol('pollObservations');

/** Attach non-enumerable polling metadata to a tool result for the runtime guard. */
export function withPollObservations<T extends object>(
  value: T,
  observations: readonly PollObservation[],
): T {
  if (observations.length === 0) {
    return value;
  }
  Object.defineProperty(value, POLL_OBSERVATION, {
    value: observations,
    enumerable: false,
    configurable: true,
  });
  return value;
}

export function pollObservationsOf(value: unknown): readonly PollObservation[] | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const observations = (value as Record<symbol, unknown>)[POLL_OBSERVATION];
  return Array.isArray(observations) ? (observations as PollObservation[]) : undefined;
}

interface Entry {
  state: string;
  at: number;
  denied: number;
}

function keyOf(tool: string, target: string): string {
  return `${tool}\u0000${target}`;
}

export function createPollGuard(options: PollGuardOptions = {}): PollGuard {
  const cooldownMs = options.cooldownMs ?? DEFAULT_POLL_COOLDOWN_MS;
  const now = options.now ?? (() => Date.now());
  const entries = new Map<string, Entry>();
  return {
    check(tool, observations) {
      if (observations.length === 0) {
        return { allow: true };
      }
      const at = now();
      for (const observation of observations) {
        const key = keyOf(tool, observation.target);
        const previous = entries.get(key);
        const cooldown = observation.cooldownMs ?? cooldownMs;
        if (
          previous !== undefined &&
          previous.state === observation.state &&
          at - previous.at < cooldown
        ) {
          previous.denied += 1;
          return {
            allow: false,
            target: observation.target,
            repeats: previous.denied,
            message: observation.message,
          };
        }
      }
      for (const observation of observations) {
        entries.set(keyOf(tool, observation.target), {
          state: observation.state,
          at,
          denied: 0,
        });
      }
      return { allow: true };
    },
    reset(tool, target) {
      if (target === undefined) {
        const prefix = `${tool}\u0000`;
        for (const key of [...entries.keys()]) {
          if (key.startsWith(prefix)) {
            entries.delete(key);
          }
        }
        return;
      }
      entries.delete(keyOf(tool, target));
    },
  };
}
