import type { Edge } from '../domain/agent-definition.ts';
import { evalWhen, type Slots } from './expr-eval.ts';
export function matchOutgoingEdge(edges: Edge[], slots: Slots): Edge | undefined {
  for (const ed of edges) {
    if (ed.when === undefined) {
      return ed;
    }
    try {
      if (evalWhen(ed.when, slots)) {
        return ed;
      }
    } catch {}
  }
  return undefined;
}
export function matchOutgoing(edges: Edge[], slots: Slots): string | undefined {
  return matchOutgoingEdge(edges, slots)?.to;
}
export function isSkippedEntry(
  nodeType: string,
  rejected: boolean | undefined,
  interruptSource?: string,
): boolean {
  if (
    nodeType === 'control:interrupt' ||
    nodeType === 'control:wait' ||
    interruptSource === 'budget' ||
    interruptSource === 'timer' ||
    interruptSource === 'wait'
  ) {
    return true;
  }
  return nodeType === 'tool:call' && rejected === true;
}
