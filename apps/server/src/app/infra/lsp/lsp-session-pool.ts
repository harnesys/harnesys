import type { LspRuntimeSettings } from '@harnesys/contracts';
import {
  createOrgState,
  evictSlot,
  type OrgState,
  recordUnexpectedExit,
  type SessionSlot,
  type StartToken,
  type Startup,
  serverAliases,
  serverSpec,
  sessionKey,
  trimSlots,
} from './lsp-session-state.ts';
import type { ResolvedLspServer } from './server-resolution.ts';
import type { LspSpawnOptions } from './spawn-lsp-server.ts';
import { StdioLspSession } from './stdio-lsp-session.ts';

const DEFAULT_MAX_RESTARTS = 3;
const IDLE_SWEEP_INTERVAL_MS = 30_000;

export interface LspSessionPoolOptions {
  spawnOptions(orgId: string, command: string): LspSpawnOptions;
  runtimeFor(orgId: string): LspRuntimeSettings;
  onMessage(orgId: string, cwd: string, serverId: string, message: Record<string, unknown>): void;
}

interface SessionRequest {
  orgId: string;
  state: OrgState;
  key: string;
  server: ResolvedLspServer;
  cwd: string;
  roots: string[];
}

export class LspSessionPool {
  private readonly orgs = new Map<string, OrgState>();
  private readonly idleSweep: ReturnType<typeof setInterval>;

  constructor(private readonly options: LspSessionPoolOptions) {
    this.idleSweep = setInterval(() => this.sweepIdle(), IDLE_SWEEP_INTERVAL_MS);
    this.idleSweep.unref?.();
  }

  async withSession<T>(
    orgId: string,
    server: ResolvedLspServer,
    cwd: string,
    roots: string[],
    fn: (session: StdioLspSession, serverId: string) => Promise<T>,
  ): Promise<T> {
    const request: SessionRequest = {
      orgId,
      state: this.stateFor(orgId),
      key: sessionKey(cwd, server.serverId, roots),
      server,
      cwd,
      roots,
    };
    const slot = await this.acquireSlot(request);
    try {
      return await fn(slot.session, slot.serverId);
    } finally {
      this.release(request, slot);
    }
  }

  invalidateOrg(orgId: string): void {
    const state = this.orgs.get(orgId);
    if (state === undefined) {
      return;
    }
    this.orgs.delete(orgId);
    for (const slot of state.slots.values()) {
      slot.retired = true;
      void slot.session.dispose().catch(() => undefined);
    }
    for (const startup of state.starting.values()) {
      startup.token.cancelled = true;
    }
    state.slots.clear();
    state.starting.clear();
    state.restarts.clear();
  }

  invalidateServer(orgId: string, serverId: string): void {
    const state = this.orgs.get(orgId);
    if (state === undefined) {
      return;
    }
    for (const [key, slot] of [...state.slots]) {
      if (!slot.aliases.has(serverId)) {
        continue;
      }
      state.slots.delete(key);
      slot.retired = true;
      state.restarts.delete(key);
      void slot.session.dispose().catch(() => undefined);
    }
    for (const [key, record] of [...state.restarts]) {
      if (record.aliases.has(serverId)) {
        state.restarts.delete(key);
      }
    }
    for (const [key, startup] of [...state.starting]) {
      if (!serverAliases(startup.token.server).has(serverId)) {
        continue;
      }
      startup.token.cancelled = true;
      state.starting.delete(key);
    }
    this.cleanupOrg(orgId, state);
  }

  async dispose(): Promise<void> {
    clearInterval(this.idleSweep);
    const states = [...this.orgs.values()];
    this.orgs.clear();
    const work: Promise<unknown>[] = [];
    for (const state of states) {
      for (const slot of state.slots.values()) {
        slot.retired = true;
        work.push(slot.session.dispose());
      }
      for (const startup of state.starting.values()) {
        startup.token.cancelled = true;
        work.push(startup.promise);
      }
      state.slots.clear();
      state.starting.clear();
      state.restarts.clear();
    }
    await Promise.allSettled(work);
  }

  private stateFor(orgId: string): OrgState {
    let state = this.orgs.get(orgId);
    if (state === undefined) {
      state = createOrgState();
      this.orgs.set(orgId, state);
    }
    return state;
  }

  private async acquireSlot(request: SessionRequest): Promise<SessionSlot> {
    const { orgId, state, key, server } = request;
    const maxSessions = Math.max(1, this.options.runtimeFor(orgId).maxSessions);
    const existing = state.slots.get(key);
    if (existing !== undefined) {
      if (existing.session.alive) {
        this.pin(existing);
        trimSlots(state, maxSessions);
        return existing;
      }
      if (existing.retired || existing.exitHandled) {
        if (state.slots.get(key) === existing) {
          state.slots.delete(key);
        }
      } else {
        recordUnexpectedExit(state, key, existing);
      }
    }
    const flight = state.starting.get(key);
    if (flight !== undefined) {
      const slot = await flight.promise;
      this.validateStarted(request, slot);
      this.pin(slot);
      trimSlots(state, maxSessions);
      return slot;
    }
    const token: StartToken = { cancelled: false, server };
    let startup: Startup | undefined;
    const promise = this.startSession(request, token, maxSessions).finally(() => {
      if (startup !== undefined && state.starting.get(key) === startup) {
        state.starting.delete(key);
      }
    });
    startup = { token, promise };
    state.starting.set(key, startup);
    const slot = await promise;
    this.validateStarted(request, slot);
    trimSlots(state, maxSessions);
    return slot;
  }

  private validateStarted(request: SessionRequest, slot: SessionSlot): void {
    const { orgId, state, key, server } = request;
    if (this.orgs.get(orgId) !== state || slot.retired) {
      throw new Error(`lsp server "${server.serverId}" was invalidated while starting`);
    }
    if (!slot.session.alive) {
      recordUnexpectedExit(state, key, slot);
      throw new Error(`lsp server "${server.serverId}" exited during startup`);
    }
  }

  private async startSession(
    request: SessionRequest,
    token: StartToken,
    maxSessions: number,
  ): Promise<SessionSlot> {
    const { orgId, state, key, server, cwd, roots } = request;
    const spec = serverSpec(server);
    const crashed = state.restarts.get(key);
    if (crashed !== undefined && crashed.count > 0) {
      if (spec.restartOnCrash !== true) {
        throw new Error(
          `lsp server "${server.serverId}" exited unexpectedly and restartOnCrash is disabled`,
        );
      }
      const maxRestarts = Math.max(0, spec.maxRestarts ?? DEFAULT_MAX_RESTARTS);
      if (crashed.count > maxRestarts) {
        throw new Error(
          `lsp server "${server.serverId}" exited unexpectedly and restart limit reached (${maxRestarts})`,
        );
      }
    }
    trimSlots(state, maxSessions - 1);
    let created: SessionSlot | undefined;
    const onMessage = (message: Record<string, unknown>): void => {
      if (token.cancelled || created?.retired || this.orgs.get(orgId) !== state) {
        return;
      }
      this.options.onMessage(orgId, cwd, server.serverId, message);
    };
    const session = await StdioLspSession.start(
      spec,
      cwd,
      roots,
      this.options.spawnOptions(orgId, spec.command),
      onMessage,
    );
    if (token.cancelled || this.orgs.get(orgId) !== state) {
      await session.dispose().catch(() => undefined);
      throw new Error(`lsp server "${server.serverId}" was invalidated while starting`);
    }
    const winner = state.slots.get(key);
    if (winner?.session.alive) {
      await session.dispose().catch(() => undefined);
      this.pin(winner);
      return winner;
    }
    const slot: SessionSlot = {
      session,
      lastUsedAt: Date.now(),
      serverId: server.serverId,
      aliases: serverAliases(server),
      inUse: 0,
      retired: false,
      exitHandled: false,
    };
    created = slot;
    this.pin(slot);
    state.slots.set(key, slot);
    trimSlots(state, maxSessions, key);
    void session.exited
      .then(() => {
        if (slot.retired || slot.exitHandled) {
          return;
        }
        recordUnexpectedExit(state, key, slot);
      })
      .catch(() => undefined);
    return slot;
  }

  private pin(slot: SessionSlot): void {
    slot.inUse += 1;
    slot.lastUsedAt = Date.now();
  }

  private release(request: SessionRequest, slot: SessionSlot): void {
    const { orgId, state } = request;
    slot.inUse = Math.max(0, slot.inUse - 1);
    slot.lastUsedAt = Date.now();
    if (this.orgs.get(orgId) !== state) {
      return;
    }
    const maxSessions = Math.max(1, this.options.runtimeFor(orgId).maxSessions);
    trimSlots(state, maxSessions);
    this.cleanupOrg(orgId, state);
  }

  private sweepIdle(): void {
    const now = Date.now();
    for (const [orgId, state] of [...this.orgs]) {
      const runtime = this.options.runtimeFor(orgId);
      if (runtime.idleTimeoutMinutes > 0) {
        const timeoutMs = runtime.idleTimeoutMinutes * 60_000;
        for (const [key, slot] of [...state.slots]) {
          if (slot.inUse > 0 || now - slot.lastUsedAt < timeoutMs) {
            continue;
          }
          evictSlot(state, key, slot);
        }
      }
      trimSlots(state, Math.max(1, runtime.maxSessions));
      this.cleanupOrg(orgId, state);
    }
  }

  private cleanupOrg(orgId: string, state: OrgState): void {
    if (
      state.slots.size === 0 &&
      state.starting.size === 0 &&
      state.restarts.size === 0 &&
      this.orgs.get(orgId) === state
    ) {
      this.orgs.delete(orgId);
    }
  }
}
