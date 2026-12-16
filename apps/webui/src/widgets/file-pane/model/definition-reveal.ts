export interface PendingReveal {
  path: string;
  lineNumber: number;
  column: number;
}
let pending: PendingReveal | null = null;
const listeners = new Set<() => void>();
function normalize(path: string): string {
  return path.replace(/^\/+/, '');
}
export function setPendingReveal(target: PendingReveal): void {
  pending = target;
  for (const listener of listeners) {
    listener();
  }
}
export function peekPendingReveal(): PendingReveal | null {
  return pending;
}
export function subscribePendingReveal(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function takePendingReveal(path: string): PendingReveal | null {
  if (!pending || normalize(pending.path) !== normalize(path)) {
    return null;
  }
  const target = pending;
  pending = null;
  return target;
}
