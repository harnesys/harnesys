import type { LspPendingRequests } from './lsp-pending-requests.ts';

export function handleLspResponse(
  requests: LspPendingRequests,
  message: Record<string, unknown>,
): boolean {
  if (message.method !== undefined || message.id === undefined) {
    return false;
  }
  if (typeof message.id === 'number') {
    if (message.error !== undefined && message.error !== null) {
      const detail =
        typeof message.error === 'string' ? message.error : JSON.stringify(message.error);
      requests.reject(message.id, new Error(`LSP error: ${detail}`));
      return true;
    }
    requests.resolve(message.id, message.result);
  }
  return true;
}

export function emitLspMessage(
  listeners: Set<(message: Record<string, unknown>) => void>,
  message: Record<string, unknown>,
): void {
  for (const listener of listeners) {
    try {
      listener(message);
    } catch {}
  }
}
