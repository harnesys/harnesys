import type {
  DeskEvent,
  EventsWatchApprovalFrame,
  EventsWatchAutomationsFrame,
  EventsWatchDeskFrame,
  EventsWatchEvalFrame,
  EventsWatchFeedsFrame,
  EventsWatchFleetFrame,
  EventsWatchIndexStateFrame,
  EventsWatchMaterializationFrame,
  EventsWatchMemoryFactsFrame,
  EventsWatchReleaseFrame,
  EventsWatchResyncFrame,
  EventsWatchSkillsFrame,
  EventsWatchSourceChangeFrame,
  EventsWatchTerminalFrame,
  EventsWatchThreadErrorEvent,
  EventsWatchThreadErrorFrame,
  EventsWatchThreadEventsFrame,
  EventsWatchThreadFilesChangedFrame,
  EventsWatchThreadLogChangedFrame,
  KnowledgeIndexState,
  TerminalWatchEvent,
} from '@harnesys/studio-shared';
import { env } from '@/shared/config/env';
import type { HostJobChangedFrame, HostsChangedFrame } from './hosts';
import { watchEventSource } from './sse';

export { watchEventSource };

export const eventsWatchUrl = `${env.localHostOrigin}/api/events/watch`;

interface WatchOptions {
  onOpen?: () => void;
  onError?: () => void;
}

function watchJson<T>(
  event: string,
  onFrame: (frame: T) => void,
  orgId?: string,
  options?: WatchOptions,
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    event,
    (data) => {
      try {
        onFrame(JSON.parse(data) as T);
      } catch {
        // ignore malformed frames
      }
    },
    orgId === undefined ? options : { orgId, ...options },
  );
}

function watchOrgJson<T extends { orgId: string }>(
  event: string,
  orgId: string,
  onFrame: (frame: T) => void,
  options?: WatchOptions,
): () => void {
  return watchJson<T>(
    event,
    (frame) => {
      if (frame.orgId === orgId) {
        onFrame(frame);
      }
    },
    orgId,
    options,
  );
}

export function watchDeskEvents(orgId: string, onEvent: (event: DeskEvent) => void): () => void {
  return watchOrgJson<EventsWatchDeskFrame>('desk', orgId, (frame) => onEvent(frame.event));
}

export function watchThreadEvents(
  orgId: string,
  onFrame: (frame: EventsWatchThreadEventsFrame) => void,
  options?: { onOpen?: () => void },
): () => void {
  return watchJson<EventsWatchThreadEventsFrame>('thread-events', onFrame, orgId, options);
}

export function watchThreadLogChanged(
  orgId: string,
  onFrame: (frame: EventsWatchThreadLogChangedFrame) => void,
): () => void {
  return watchJson<EventsWatchThreadLogChangedFrame>('thread-log-changed', onFrame, orgId);
}

export function watchThreadFilesChanged(
  orgId: string,
  onFrame: (frame: EventsWatchThreadFilesChangedFrame) => void,
): () => void {
  return watchOrgJson<EventsWatchThreadFilesChangedFrame>(
    'thread-files-changed',
    orgId,
    (frame) => {
      if (frame.threadId) {
        onFrame(frame);
      }
    },
  );
}

export function watchResync(
  orgId: string,
  onResync: (frame: EventsWatchResyncFrame) => void,
): () => void {
  return watchOrgJson<EventsWatchResyncFrame>('resync', orgId, onResync);
}

export function watchMemoryFacts(
  orgId: string,
  onFrame: (frame: EventsWatchMemoryFactsFrame) => void,
): () => void {
  return watchOrgJson<EventsWatchMemoryFactsFrame>('memory-facts-changed', orgId, onFrame);
}

export function watchAutomationsEvents(
  orgId: string,
  onChange: (frame: EventsWatchAutomationsFrame) => void,
): () => void {
  return watchOrgJson<EventsWatchAutomationsFrame>('automations-changed', orgId, onChange);
}

export function watchEvalsChanged(
  orgId: string,
  onChange: (frame: EventsWatchEvalFrame) => void,
  options?: WatchOptions,
): () => void {
  return watchOrgJson<EventsWatchEvalFrame>('evals.changed', orgId, onChange, options);
}

export const FEEDS_CHANGED_TOPIC = 'feeds-changed';

export function watchFeedsChanged(
  orgId: string,
  onChange: (frame: EventsWatchFeedsFrame) => void,
  options?: WatchOptions,
): () => void {
  return watchOrgJson<EventsWatchFeedsFrame>(FEEDS_CHANGED_TOPIC, orgId, onChange, options);
}

export function watchTerminalEvents(
  onEvent: (orgId: string, frame: TerminalWatchEvent) => void,
  orgId?: string,
): () => void {
  return watchJson<EventsWatchTerminalFrame>(
    'terminal',
    (frame) => onEvent(frame.orgId, frame.event),
    orgId,
  );
}

export function watchApprovalEvents(
  onEvent: (orgId: string, frame: EventsWatchApprovalFrame) => void,
  orgId?: string,
): () => void {
  return watchJson<EventsWatchApprovalFrame>(
    'approval',
    (frame) => onEvent(frame.orgId, frame),
    orgId,
  );
}

export function watchThreadErrors(
  onEvent: (orgId: string, event: EventsWatchThreadErrorEvent) => void,
  orgId?: string,
): () => void {
  return watchJson<EventsWatchThreadErrorFrame>(
    'thread-error',
    (frame) => onEvent(frame.orgId, frame.event),
    orgId,
  );
}

export function watchSourceChanges(
  onEvent: (frame: EventsWatchSourceChangeFrame) => void,
  orgId?: string,
): () => void {
  return watchJson<EventsWatchSourceChangeFrame>('source-change', onEvent, orgId);
}

export function watchSkillsChanged(
  onEvent: (frame: EventsWatchSkillsFrame) => void,
  orgId?: string,
): () => void {
  return watchJson<EventsWatchSkillsFrame>('skills-changed', onEvent, orgId);
}

export function watchReleaseAvailable(
  onEvent: (frame: EventsWatchReleaseFrame) => void,
  orgId?: string,
): () => void {
  return watchJson<EventsWatchReleaseFrame>('release-available', onEvent, orgId);
}

export function watchKnowledgeIndexStates(
  onState: (sourceId: string, state: KnowledgeIndexState) => void,
  orgId?: string,
): () => void {
  return watchJson<EventsWatchIndexStateFrame>(
    'index-state',
    (frame) => onState(frame.sourceId, frame.state),
    orgId,
  );
}

export function watchFleetChanged(
  orgId: string,
  onEvent: () => void,
  options?: WatchOptions,
): () => void {
  return watchOrgJson<EventsWatchFleetFrame>('fleet-changed', orgId, () => onEvent(), options);
}

export function watchHostsChanged(
  orgId: string,
  onEvent: () => void,
  options?: WatchOptions,
): () => void {
  return watchOrgJson<HostsChangedFrame>('hosts-changed', orgId, () => onEvent(), options);
}

export function watchHostJobChanged(
  orgId: string,
  onFrame: (frame: HostJobChangedFrame) => void,
  options?: WatchOptions,
): () => void {
  return watchOrgJson<HostJobChangedFrame>('host-job-changed', orgId, onFrame, options);
}

export function watchMaterializationChanged(
  orgId: string,
  onEvent: (frame: EventsWatchMaterializationFrame) => void,
  options?: WatchOptions,
): () => void {
  return watchOrgJson<EventsWatchMaterializationFrame>(
    'materialization-changed',
    orgId,
    onEvent,
    options,
  );
}

export function watchKnowledgeIndexState(
  orgId: string,
  sourceId: string,
  onState: (state: KnowledgeIndexState) => void,
): () => void {
  return watchKnowledgeIndexStates((frameSourceId, state) => {
    if (frameSourceId === sourceId) {
      onState(state);
    }
  }, orgId);
}
