import type { CompiledWorkflowGraph } from 'harnesys';

export function graphPrefixOf(prefix: string): string {
  return prefix;
}

export function findCompiledGraphNode(graph: CompiledWorkflowGraph, nodeId: string) {
  return graph.nodes[nodeId];
}

export function ancestorPrefixes(scopePrefix: string): string[] {
  if (scopePrefix === 'root') {
    return ['root'];
  }
  const segments = scopePrefix.split('/');
  const prefixes: string[] = [];
  for (let index = 1; index <= segments.length; index += 1) {
    prefixes.push(segments.slice(0, index).join('/'));
  }
  return prefixes;
}

function isScopeInstanceSegment(segment: string): boolean {
  return /\[[0-9]+\]$/.test(segment) || segment.startsWith('branch:');
}

export function isVisible(stepPath: string, scopePrefix: string, allowed: string[]): boolean {
  if (stepPath === scopePrefix) {
    return true;
  }
  if (stepPath.startsWith(`${scopePrefix}/`)) {
    return true;
  }
  let best = '';
  for (const prefix of allowed) {
    if (stepPath.startsWith(`${prefix}/`) && prefix.length > best.length) {
      best = prefix;
    }
  }
  if (best.length === 0) {
    return false;
  }
  const remainder = stepPath.slice(best.length + 1);
  if (remainder.length === 0) {
    return true;
  }
  const first = remainder.split('/')[0] ?? '';
  return !isScopeInstanceSegment(first);
}
