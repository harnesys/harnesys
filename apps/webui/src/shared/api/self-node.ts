const projectNodeCache = new Map<string, string>();
const SELF_NODE_STORAGE_KEY = 'harnesys.self-node.v1';
let selfNodeCache: string | null = null;

export function rememberProjectNode(projectId: string, nodeId: string): void {
  projectNodeCache.set(projectId, nodeId);
}

export function rememberSelfNode(nodeId: string): void {
  selfNodeCache = nodeId;
  try {
    globalThis.sessionStorage?.setItem(SELF_NODE_STORAGE_KEY, nodeId);
  } catch {
    // Storage can be unavailable in private/embedded contexts; the in-memory cache still works.
  }
}

export function projectNodeCached(projectId: string): string | null {
  return projectNodeCache.get(projectId) ?? null;
}

export function selfNodeCached(): string | null {
  if (selfNodeCache !== null) {
    return selfNodeCache;
  }
  try {
    const stored = globalThis.sessionStorage?.getItem(SELF_NODE_STORAGE_KEY) ?? null;
    if (stored) {
      selfNodeCache = stored;
      return stored;
    }
  } catch {
    // Ignore storage access failures and fall back to the in-memory cache.
  }
  return null;
}

export function isRemoteProjectCached(projectId: string): boolean {
  if (selfNodeCache === null) {
    return false;
  }
  const node = projectNodeCache.get(projectId);
  return node !== undefined && node !== selfNodeCache;
}
