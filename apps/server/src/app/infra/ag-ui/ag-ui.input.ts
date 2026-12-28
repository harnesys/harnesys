import type { AgUiMessage } from './ag-ui.types.ts';

function textOfContentPart(part: unknown): string | null {
  if (typeof part !== 'object' || part === null) {
    return null;
  }
  const record = part as Record<string, unknown>;
  if (record.type !== 'text' || typeof record.text !== 'string') {
    return null;
  }
  return record.text;
}

export function extractMessageText(message: AgUiMessage): string {
  const content = message.content;
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  return content
    .map(textOfContentPart)
    .filter((text): text is string => text !== null)
    .join('');
}

export function extractLastUserText(messages: readonly AgUiMessage[]): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === 'user') {
      return extractMessageText(message);
    }
  }
  return null;
}

/**
 * Legacy AG-UI clients answered interrupts through forwardedProps
 * (`forwardedProps.command.resume` or `forwardedProps.resume`) before the 1.0
 * `resume` array existed. We accept either shape as the payload for the active
 * interrupt on the thread.
 */
export function legacyResumePayload(forwardedProps: unknown): { payload: unknown } | null {
  if (typeof forwardedProps !== 'object' || forwardedProps === null) {
    return null;
  }
  const record = forwardedProps as Record<string, unknown>;
  const command = record.command;
  if (typeof command === 'object' && command !== null) {
    const nested = command as Record<string, unknown>;
    if (nested.resume !== undefined) {
      return { payload: nested.resume };
    }
  }
  if (record.resume !== undefined) {
    return { payload: record.resume };
  }
  return null;
}
