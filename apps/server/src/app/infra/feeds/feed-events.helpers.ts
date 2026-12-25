import type { ActorRef, FeedActorKind } from '@harnesys/contracts';

export interface FieldEntry {
  label: string;
  value: string;
}

export function clip(value: string, max = 500): string {
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, max - 1)}…`;
}

export function formatDuration(
  start: string | null | undefined,
  end: string | null | undefined,
): string | null {
  if (start === null || start === undefined || end === null || end === undefined) {
    return null;
  }
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
    return null;
  }
  const ms = endMs - startMs;
  if (ms < 1000) {
    return `${ms}ms`;
  }
  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60);
  return `${minutes}m ${remainder}s`;
}

export function workflowActor(initiator: ActorRef | null): {
  actorId: string | null;
  actorKind: FeedActorKind;
  actorLabel: string;
} {
  if (initiator === null) {
    return { actorId: null, actorKind: 'system', actorLabel: 'System' };
  }
  return {
    actorId: initiator.id,
    actorKind: initiator.kind,
    actorLabel: initiator.displayName,
  };
}
