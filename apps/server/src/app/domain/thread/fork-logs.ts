import { isMemoryUsagePurpose } from '@harnesys/contracts';
import type { ContextEventKind, MessageSource, SessionEvent } from 'harnesys';
import { contextMessageOf, sourceOfEvent, stampMessageSource } from 'harnesys';

export interface SeedMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: unknown[];
  origin?: string;
  kind?: 'context';
  contextKind?: ContextEventKind;
  contextHash?: string;
  contextSupersedes?: true;
  src?: MessageSource | null;
}

export interface BranchThreadRef {
  id: string;
  parentThreadId: string | null;
  forkAt: string | null;
}

const MAX_BRANCH_DEPTH = 8;

function eventIdOf(event: SessionEvent): string | undefined {
  return 'id' in event ? event.id : undefined;
}

function clientEventIdOf(event: SessionEvent): string | undefined {
  return 'clientEventId' in event ? event.clientEventId : undefined;
}

export function cutParentEvents(events: SessionEvent[], forkAt: string): SessionEvent[] {
  let runEnd = -1;
  for (let i = 0; i < events.length; i += 1) {
    if (events[i]?.runId === forkAt) {
      runEnd = i;
    }
  }
  if (runEnd !== -1) {
    return events.slice(0, runEnd + 1);
  }
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (!event) {
      continue;
    }
    if (eventIdOf(event) === forkAt || clientEventIdOf(event) === forkAt) {
      return events.slice(0, i + 1);
    }
  }
  return [];
}

function userSeedOf(event: Extract<SessionEvent, { type: 'user' }>): SeedMessage {
  const message: SeedMessage = { role: 'user', content: event.text };
  if (event.attachments) {
    message.attachments = event.attachments;
  }
  if (event.origin) {
    message.origin = event.origin;
  }
  stampMessageSource(message, sourceOfEvent(event));
  return message;
}

function usageTextOf(event: SessionEvent): string | null {
  if (event.type !== 'model.usage' || isMemoryUsagePurpose(event.purpose)) {
    return null;
  }
  return typeof event.text === 'string' && event.text ? event.text : null;
}

export function seedMessagesFromEvents(events: SessionEvent[]): SeedMessage[] {
  const messages: SeedMessage[] = [];
  let run: { runId: string; text: string; src: MessageSource } | null = null;
  const flushRun = () => {
    if (run && run.text.length > 0) {
      const message: SeedMessage = { role: 'assistant', content: run.text };
      stampMessageSource(message, run.src);
      messages.push(message);
    }
    run = null;
  };
  for (const event of events) {
    if (event.type === 'user') {
      flushRun();
      messages.push(userSeedOf(event));
      continue;
    }
    if (event.type === 'context') {
      flushRun();
      const contextMessage = contextMessageOf({
        kind: event.kind,
        text: event.text,
        hash: event.hash,
        supersedes: event.supersedes === true,
      });
      const message: SeedMessage = {
        role: 'user',
        content: contextMessage.content,
        kind: 'context',
        contextKind: event.kind,
        contextHash: event.hash,
        ...(event.supersedes === true ? { contextSupersedes: true } : {}),
      };
      stampMessageSource(message, sourceOfEvent(event));
      messages.push(message);
      continue;
    }
    const text = usageTextOf(event);
    if (text === null) {
      continue;
    }
    const runId = event.runId ?? '';
    if (!run || run.runId !== runId) {
      flushRun();
      run = { runId, text, src: sourceOfEvent(event) };
      continue;
    }
    run.text += text;
  }
  flushRun();
  return messages;
}

export async function collectInheritedEvents(
  listByThread: (threadId: string) => Promise<SessionEvent[]>,
  findThread: (threadId: string) => Promise<BranchThreadRef | undefined>,
  thread: BranchThreadRef,
  depth = 0,
): Promise<SessionEvent[]> {
  if (!thread.parentThreadId || !thread.forkAt || depth >= MAX_BRANCH_DEPTH) {
    return [];
  }
  const parent = await findThread(thread.parentThreadId);
  if (!parent) {
    return [];
  }
  const [parentOwn, upper] = await Promise.all([
    listByThread(parent.id),
    collectInheritedEvents(listByThread, findThread, parent, depth + 1),
  ]);
  return [...upper, ...cutParentEvents(parentOwn, thread.forkAt)];
}
