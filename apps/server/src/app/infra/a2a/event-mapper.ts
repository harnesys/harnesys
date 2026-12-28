import type { SessionEvent } from 'harnesys';
import type { A2ATaskRecord } from './task-store.ts';
import {
  A2A_TEXT_MEDIA_TYPE,
  type A2AArtifact,
  type A2AStreamResponse,
  type A2ATaskState,
  agentMessage,
  isA2ATaskTerminal,
} from './types.ts';

export const A2A_RESPONSE_ARTIFACT_ID = 'response';

function setState(task: A2ATaskRecord, state: A2ATaskState, nowIso: string): void {
  task.state = state;
  task.updatedAt = nowIso;
}

function statusUpdate(task: A2ATaskRecord, nowIso: string, message?: string): A2AStreamResponse {
  let statusMessage = task.statusMessage;
  if (message !== undefined) {
    statusMessage = agentMessage({
      text: message,
      contextId: task.contextId,
      taskId: task.id,
    });
    task.statusMessage = statusMessage;
  }
  task.updatedAt = nowIso;
  return {
    statusUpdate: {
      taskId: task.id,
      contextId: task.contextId,
      status: {
        state: task.state,
        timestamp: task.updatedAt,
        ...(statusMessage === null ? {} : { message: statusMessage }),
      },
    },
  };
}

function responseArtifactOf(task: A2ATaskRecord): A2AArtifact | undefined {
  return task.artifacts.find((artifact) => artifact.artifactId === A2A_RESPONSE_ARTIFACT_ID);
}

function appendResponseText(task: A2ATaskRecord, text: string): void {
  if (text.length === 0) {
    return;
  }
  task.responseText += text;
  const existing = responseArtifactOf(task);
  if (existing === undefined) {
    task.artifacts.push({
      artifactId: A2A_RESPONSE_ARTIFACT_ID,
      name: 'response',
      parts: [{ text, mediaType: A2A_TEXT_MEDIA_TYPE }],
    });
    return;
  }
  existing.parts = [{ text: task.responseText, mediaType: A2A_TEXT_MEDIA_TYPE }];
}

function replaceResponseText(task: A2ATaskRecord, text: string): void {
  task.responseText = text;
  const existing = responseArtifactOf(task);
  if (existing !== undefined) {
    existing.parts = [{ text, mediaType: A2A_TEXT_MEDIA_TYPE }];
    return;
  }
  task.artifacts.push({
    artifactId: A2A_RESPONSE_ARTIFACT_ID,
    name: 'response',
    parts: [{ text, mediaType: A2A_TEXT_MEDIA_TYPE }],
  });
}

function artifactChunkEvent(
  task: A2ATaskRecord,
  chunk: string,
  options: { append: boolean; lastChunk: boolean },
): A2AStreamResponse {
  return {
    artifactUpdate: {
      taskId: task.id,
      contextId: task.contextId,
      artifact: {
        artifactId: A2A_RESPONSE_ARTIFACT_ID,
        name: 'response',
        parts: [{ text: chunk, mediaType: A2A_TEXT_MEDIA_TYPE }],
      },
      append: options.append,
      lastChunk: options.lastChunk,
    },
  };
}

function pushAgentHistory(task: A2ATaskRecord, text: string): void {
  if (text.length === 0) {
    return;
  }
  task.history.push(agentMessage({ text, contextId: task.contextId, taskId: task.id }));
}

function finalRemainder(text: string, current: string): string {
  if (text.startsWith(current)) {
    return text.slice(current.length);
  }
  if (text.includes(current)) {
    return '';
  }
  return text;
}

function completeTask(task: A2ATaskRecord, finalText: string, nowIso: string): A2AStreamResponse[] {
  const events: A2AStreamResponse[] = [];
  const text = finalText.length > 0 ? finalText : task.responseText;
  if (text.length > 0 && task.responseText.length === 0) {
    replaceResponseText(task, text);
    events.push(artifactChunkEvent(task, text, { append: false, lastChunk: true }));
  } else if (text.length > 0 && text !== task.responseText) {
    const remainder = finalRemainder(text, task.responseText);
    replaceResponseText(task, text);
    if (remainder.length > 0) {
      events.push(artifactChunkEvent(task, remainder, { append: true, lastChunk: true }));
    }
  }
  setState(task, 'TASK_STATE_COMPLETED', nowIso);
  task.statusMessage = null;
  task.pendingAskId = null;
  pushAgentHistory(task, text);
  events.push(statusUpdate(task, nowIso));
  return events;
}

function failTask(task: A2ATaskRecord, message: string, nowIso: string): A2AStreamResponse[] {
  setState(task, 'TASK_STATE_FAILED', nowIso);
  task.pendingAskId = null;
  return [statusUpdate(task, nowIso, message.length > 0 ? message : 'Run failed')];
}

function cancelTask(task: A2ATaskRecord, reason: string, nowIso: string): A2AStreamResponse[] {
  setState(task, 'TASK_STATE_CANCELED', nowIso);
  task.pendingAskId = null;
  return [statusUpdate(task, nowIso, reason.length > 0 ? reason : 'Run cancelled')];
}

function textDeltaEvents(task: A2ATaskRecord, text: string, nowIso: string): A2AStreamResponse[] {
  const events: A2AStreamResponse[] = [];
  if (task.state === 'TASK_STATE_SUBMITTED') {
    setState(task, 'TASK_STATE_WORKING', nowIso);
    events.push(statusUpdate(task, nowIso));
  }
  if (text.length === 0) {
    return events;
  }
  const hadResponse = task.responseText.length > 0;
  appendResponseText(task, text);
  task.updatedAt = nowIso;
  events.push(
    artifactChunkEvent(task, text, {
      append: hadResponse,
      lastChunk: false,
    }),
  );
  return events;
}

function askEvents(
  task: A2ATaskRecord,
  event: Extract<SessionEvent, { type: 'ask' }>,
  nowIso: string,
): A2AStreamResponse[] {
  setState(task, 'TASK_STATE_INPUT_REQUIRED', nowIso);
  task.pendingAskId = event.askId;
  const prompt =
    event.prompt?.trim() && event.prompt.trim().length > 0
      ? event.prompt
      : `Run is waiting for input (${event.source})`;
  return [statusUpdate(task, nowIso, prompt)];
}

function resumedEvents(task: A2ATaskRecord, nowIso: string): A2AStreamResponse[] {
  if (task.state !== 'TASK_STATE_INPUT_REQUIRED' && task.state !== 'TASK_STATE_WORKING') {
    return [];
  }
  setState(task, 'TASK_STATE_WORKING', nowIso);
  task.pendingAskId = null;
  return [statusUpdate(task, nowIso)];
}

export function markTaskContinued(task: A2ATaskRecord, nowIso: string): A2AStreamResponse[] {
  if (isA2ATaskTerminal(task.state)) {
    return [];
  }
  setState(task, 'TASK_STATE_WORKING', nowIso);
  task.pendingAskId = null;
  task.statusMessage = null;
  return [statusUpdate(task, nowIso)];
}

export function applySessionEventToTask(
  task: A2ATaskRecord,
  event: SessionEvent,
  nowIso: string,
): A2AStreamResponse[] {
  if (isA2ATaskTerminal(task.state)) {
    return [];
  }
  switch (event.type) {
    case 'run.started':
      if (task.state !== 'TASK_STATE_SUBMITTED') {
        return [];
      }
      setState(task, 'TASK_STATE_WORKING', nowIso);
      return [statusUpdate(task, nowIso)];
    case 'text-delta':
      return textDeltaEvents(task, event.text, nowIso);
    case 'ask':
      return askEvents(task, event, nowIso);
    case 'run.completed':
    case 'done':
      return completeTask(task, event.text ?? '', nowIso);
    case 'run.cancelled':
      return cancelTask(task, event.reason, nowIso);
    case 'run.failed':
      return failTask(task, event.message, nowIso);
    case 'error':
      return failTask(task, event.message || `Run error (${event.code})`, nowIso);
    case 'run.resumed':
      return resumedEvents(task, nowIso);
    default:
      return [];
  }
}

export function markTaskCanceledByRequest(
  task: A2ATaskRecord,
  reason: string,
  nowIso: string,
): A2AStreamResponse[] {
  if (isA2ATaskTerminal(task.state)) {
    return [];
  }
  return cancelTask(task, reason, nowIso);
}

export function markTaskFailed(
  task: A2ATaskRecord,
  message: string,
  nowIso: string,
): A2AStreamResponse[] {
  if (isA2ATaskTerminal(task.state)) {
    return [];
  }
  return failTask(task, message, nowIso);
}
