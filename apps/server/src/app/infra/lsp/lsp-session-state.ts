import type { LspServerSpec } from 'harnesys';
import type { ResolvedLspServer } from './server-resolution.ts';
import type { StdioLspSession } from './stdio-lsp-session.ts';

export interface SessionSlot {
  session: StdioLspSession;
  lastUsedAt: number;
  serverId: string;
  aliases: ReadonlySet<string>;
  inUse: number;
  retired: boolean;
  exitHandled: boolean;
}

export interface RestartRecord {
  count: number;
  aliases: ReadonlySet<string>;
}

export interface StartToken {
  cancelled: boolean;
  server: ResolvedLspServer;
}

export interface Startup {
  token: StartToken;
  promise: Promise<SessionSlot>;
}

export interface OrgState {
  slots: Map<string, SessionSlot>;
  starting: Map<string, Startup>;
  restarts: Map<string, RestartRecord>;
}

export function createOrgState(): OrgState {
  return { slots: new Map(), starting: new Map(), restarts: new Map() };
}

export function sessionKey(cwd: string, serverId: string, roots: string[]): string {
  return `${cwd}::${serverId}::${[...roots].sort().join('|')}`;
}

export function serverAliases(server: ResolvedLspServer): ReadonlySet<string> {
  if (server.origin === 'file') {
    return new Set([server.serverId, server.spec.serverId]);
  }
  return new Set([server.serverId]);
}

export function serverSpec(server: ResolvedLspServer): LspServerSpec {
  const spec: LspServerSpec = { ...server.spec };
  if (spec.transport === 'socket') {
    throw new Error(`lsp transport "socket" is not supported (server ${server.serverId})`);
  }
  return spec;
}

export function evictSlot(state: OrgState, key: string, slot: SessionSlot): void {
  if (state.slots.get(key) === slot) {
    state.slots.delete(key);
  }
  slot.retired = true;
  state.restarts.delete(key);
  void slot.session.dispose().catch(() => undefined);
}

export function trimSlots(state: OrgState, max: number, excludeKey?: string): void {
  while (state.slots.size > max) {
    const key = oldestIdleKey(state, excludeKey);
    if (key === undefined) {
      return;
    }
    const victim = state.slots.get(key);
    if (victim === undefined) {
      return;
    }
    evictSlot(state, key, victim);
  }
}

function oldestIdleKey(state: OrgState, excludeKey?: string): string | undefined {
  let oldestKey: string | undefined;
  let oldestAt = Number.POSITIVE_INFINITY;
  for (const [key, slot] of state.slots) {
    if (key === excludeKey || slot.inUse > 0 || slot.lastUsedAt >= oldestAt) {
      continue;
    }
    oldestAt = slot.lastUsedAt;
    oldestKey = key;
  }
  return oldestKey;
}

export function recordUnexpectedExit(state: OrgState, key: string, slot: SessionSlot): void {
  slot.exitHandled = true;
  if (state.slots.get(key) === slot) {
    state.slots.delete(key);
  }
  const previous = state.restarts.get(key);
  state.restarts.set(key, {
    count: (previous?.count ?? 0) + 1,
    aliases: previous?.aliases ?? slot.aliases,
  });
}
