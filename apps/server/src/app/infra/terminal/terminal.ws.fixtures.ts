import { Container } from '@harnesys/brix';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import type { ProcessJobRegistry } from 'harnesys';
import { Hono } from 'hono';
import {
  NodeTicketAccess,
  type VerifiedNodeTicket,
} from '../../application/identity/node-ticket-access.ts';
import { signTicket } from '../../application/identity/ticket-codec.ts';
import {
  type CreateTerminalSessionInput,
  type OpenTerminalStreamInput,
  type TerminalDataListener,
  type TerminalExitListener,
  type TerminalJobSnapshot,
  type TerminalScrollback,
  type TerminalSessionListOptions,
  TerminalSessionsPort,
  type TerminalStreamHandle,
} from '../../domain/terminal/terminal-session.port.ts';
import { bunWebsocket } from '../ws/bun-websocket.ts';
import { registerTerminalWs } from './terminal.ws.ts';

export const ORG_A = '11111111-1111-4111-8111-111111111111';
export const ORG_B = '22222222-2222-4222-8222-222222222222';
const NODE_ID = 'node-local-1';
const KEY_A = 'secret-org-a-key-1234567890';
const KEY_B = 'secret-org-b-key-1234567890';

export interface FakeSessionEntry {
  record: TerminalSessionRecord;
  scrollback: string;
  dataListeners: Set<TerminalDataListener>;
  exitListeners: Set<TerminalExitListener>;
}

export class FakeTerminalSessions extends TerminalSessionsPort {
  readonly sessions = new Map<string, FakeSessionEntry>();
  readonly resizeCalls: Array<{ sessionId: string; cols: number; rows: number }> = [];
  readonly writeCalls: Array<{ sessionId: string; data: string }> = [];
  subscribeCallCount = 0;

  add(record: TerminalSessionRecord, scrollback = ''): FakeSessionEntry {
    const entry: FakeSessionEntry = {
      record,
      scrollback,
      dataListeners: new Set(),
      exitListeners: new Set(),
    };
    this.sessions.set(record.id, entry);
    return entry;
  }

  emitData(sessionId: string, chunk: string): void {
    const entry = this.sessions.get(sessionId);
    if (!entry) {
      return;
    }
    for (const listener of [...entry.dataListeners]) {
      listener(chunk);
    }
  }

  list(_projectId: string, _options?: TerminalSessionListOptions): TerminalSessionRecord[] {
    return [];
  }

  listAll(_orgId?: string, _options?: TerminalSessionListOptions): TerminalSessionRecord[] {
    return [];
  }

  get(sessionId: string, orgId?: string): TerminalSessionRecord | null {
    const record = this.sessions.get(sessionId)?.record ?? null;
    if (!record) {
      return null;
    }
    if (orgId !== undefined && (!record.orgId || record.orgId !== orgId)) {
      return null;
    }
    return record;
  }

  create(_input: CreateTerminalSessionInput): TerminalSessionRecord {
    throw new Error('not implemented');
  }

  openStream(_input: OpenTerminalStreamInput): TerminalStreamHandle {
    throw new Error('not implemented');
  }

  upsertExternal(_job: TerminalJobSnapshot): void {}

  jobRegistry(): ProcessJobRegistry {
    throw new Error('not implemented');
  }

  write(sessionId: string, data: string): boolean {
    this.writeCalls.push({ sessionId, data });
    return true;
  }

  rename(_sessionId: string, _title: string, _orgId?: string): TerminalSessionRecord | null {
    return null;
  }

  resize(sessionId: string, cols: number, rows: number): boolean {
    this.resizeCalls.push({ sessionId, cols, rows });
    return true;
  }

  subscribe(
    sessionId: string,
    onData: TerminalDataListener,
    onExit?: TerminalExitListener,
  ): (() => void) | null {
    const entry = this.sessions.get(sessionId);
    if (!entry) {
      return null;
    }
    this.subscribeCallCount += 1;
    entry.dataListeners.add(onData);
    if (onExit) {
      entry.exitListeners.add(onExit);
    }
    return () => {
      entry.dataListeners.delete(onData);
      if (onExit) {
        entry.exitListeners.delete(onExit);
      }
    };
  }

  scrollback(sessionId: string): TerminalScrollback | null {
    const entry = this.sessions.get(sessionId);
    if (!entry) {
      return null;
    }
    return { text: entry.scrollback, truncated: false };
  }

  stop(_sessionId: string, _orgId?: string): boolean {
    return false;
  }

  delete(_sessionId: string, _orgId?: string): boolean {
    return false;
  }

  archive(_sessionId: string, _orgId?: string): TerminalSessionRecord | null {
    return null;
  }

  unarchive(_sessionId: string, _orgId?: string): TerminalSessionRecord | null {
    return null;
  }

  listArchived(_orgId?: string): TerminalSessionRecord[] {
    return [];
  }

  deleteArchivedBefore(_cutoff: string, _orgId?: string): number {
    return 0;
  }
}

export function createFakeTickets(options?: { onVerify?: () => Promise<void> }): {
  tickets: NodeTicketAccess;
  consumed: string[];
} {
  const keys = new Map<string, string>([
    [ORG_A, KEY_A],
    [ORG_B, KEY_B],
  ]);
  const consumed: string[] = [];
  const consumedSet = new Set<string>();
  const fake = new NodeTicketAccess(
    { read: () => null } as never,
    { get: async (orgId: string) => keys.get(orgId) ?? null } as never,
    { list: () => [{ orgId: ORG_A }, { orgId: ORG_B }] } as never,
    { get: () => ({ id: NODE_ID }) } as never,
    {
      has: (orgId: string, jti: string) => consumedSet.has(`${orgId}:${jti}`),
      consume: (orgId: string, jti: string) => {
        consumedSet.add(`${orgId}:${jti}`);
        consumed.push(`${orgId}:${jti}`);
      },
    } as never,
  );
  if (options?.onVerify) {
    const originalVerify = fake.verify.bind(fake);
    const gate = options.onVerify;
    fake.verify = async (input): Promise<VerifiedNodeTicket> => {
      await gate();
      return originalVerify(input);
    };
  }
  return { tickets: fake, consumed };
}

export function makeTicket(orgId: string, actions: string[]): Promise<string> {
  const secret = orgId === ORG_A ? KEY_A : KEY_B;
  const nowSec = Math.floor(Date.now() / 1000);
  return signTicket(secret, {
    v: 1,
    jti: crypto.randomUUID(),
    orgId,
    nodeId: NODE_ID,
    userId: 'user-1',
    actions,
    iat: nowSec,
    exp: nowSec + 60,
  });
}

export function sessionRecord(overrides: Partial<TerminalSessionRecord>): TerminalSessionRecord {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    projectId: overrides.projectId ?? 'project-1',
    title: overrides.title ?? 'Terminal',
    cwd: overrides.cwd ?? '/tmp',
    createdAt: new Date().toISOString(),
    archivedAt: null,
    exitCode: null,
    exited: false,
    origin: 'user',
    orgId: ORG_A,
    ...overrides,
  };
}

export function startWsServer(
  sessions: TerminalSessionsPort,
  tickets: NodeTicketAccess,
  servers: Array<ReturnType<typeof Bun.serve>>,
): number {
  const app = new Hono();
  const container = new Container();
  container.register({ provide: TerminalSessionsPort, useValue: sessions });
  container.register({ provide: NodeTicketAccess, useValue: tickets });
  registerTerminalWs(app, container);
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (req, srv) => app.fetch(req, srv),
    websocket: bunWebsocket,
  });
  servers.push(server);
  if (server.port === undefined) {
    throw new Error('server did not bind a port');
  }
  return server.port;
}
