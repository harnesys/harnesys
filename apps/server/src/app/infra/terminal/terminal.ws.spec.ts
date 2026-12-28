import { afterEach, describe, expect, test } from 'bun:test';
import {
  createFakeTickets,
  FakeTerminalSessions,
  makeTicket,
  ORG_A,
  ORG_B,
  sessionRecord,
  startWsServer,
} from './terminal.ws.fixtures.ts';
import { TERMINAL_WS_TICKET_PROTOCOL_PREFIX, wsTicketCredentialOf } from './terminal.ws.ts';

const servers: Array<ReturnType<typeof Bun.serve>> = [];

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.stop(true);
  }
});

describe('wsTicketCredentialOf', () => {
  test('reads ticket from Sec-WebSocket-Protocol, X-Harnesys-Ticket, or ?ticket=', () => {
    const fromProtocol = new Request('http://localhost/api/terminals/s1', {
      headers: { 'sec-websocket-protocol': 'other, harnesys-ticket.abc.def' },
    });
    expect(wsTicketCredentialOf(fromProtocol)).toBe('abc.def');

    const fromHeader = new Request('http://localhost/api/terminals/s1?ticket=query-val', {
      headers: { 'X-Harnesys-Ticket': 'header-val' },
    });
    expect(wsTicketCredentialOf(fromHeader)).toBe('header-val');

    const fromQuery = new Request('http://localhost/api/terminals/s1?ticket=query-val');
    expect(wsTicketCredentialOf(fromQuery)).toBe('query-val');

    const emptyProtocol = new Request('http://localhost/api/terminals/s1', {
      headers: { 'sec-websocket-protocol': 'harnesys-ticket.' },
    });
    expect(wsTicketCredentialOf(emptyProtocol)).toBeNull();
  });
});

describe('registerTerminalWs isolation and lifecycle', () => {
  test('rejects cross-org attach with 1008, sends no history/data, and accepts no input', async () => {
    const sessions = new FakeTerminalSessions();
    const orgBSession = sessions.add(
      sessionRecord({ id: 'sess-b', orgId: ORG_B }),
      'SECRET-ORG-B-SCROLLBACK',
    );
    const { tickets } = createFakeTickets();
    const port = startWsServer(sessions, tickets, servers);
    const orgATicket = await makeTicket(ORG_A, ['terminal.open']);

    const received: string[] = [];
    const closeResult = await new Promise<{ code: number; reason: string }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/api/terminals/sess-b?cols=100&rows=40`, [
        `${TERMINAL_WS_TICKET_PROTOCOL_PREFIX}${orgATicket}`,
      ]);
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ type: 'in', data: 'rm -rf /\n' }));
      });
      ws.addEventListener('message', (event) => {
        received.push(String(event.data));
      });
      ws.addEventListener('close', (event) => {
        resolve({ code: event.code, reason: event.reason });
      });
      ws.addEventListener('error', (err) => reject(err));
    });

    expect(closeResult.code).toBe(1008);
    expect(received).toEqual([]);
    expect(sessions.resizeCalls).toEqual([]);
    expect(sessions.writeCalls).toEqual([]);
    expect(orgBSession.dataListeners.size).toBe(0);
    expect(sessions.subscribeCallCount).toBe(0);
  });

  test('rejects attach when session has no orgId', async () => {
    const sessions = new FakeTerminalSessions();
    const record = sessionRecord({ id: 'sess-no-org', orgId: '' });
    delete (record as { orgId?: string }).orgId;
    sessions.add(record, 'should-not-leak');
    const { tickets } = createFakeTickets();
    const port = startWsServer(sessions, tickets, servers);
    const orgATicket = await makeTicket(ORG_A, ['terminal.open']);

    const received: string[] = [];
    const closeResult = await new Promise<{ code: number }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/api/terminals/sess-no-org`, [
        `${TERMINAL_WS_TICKET_PROTOCOL_PREFIX}${orgATicket}`,
      ]);
      ws.addEventListener('message', (event) => received.push(String(event.data)));
      ws.addEventListener('close', (event) => resolve({ code: event.code }));
      ws.addEventListener('error', (err) => reject(err));
    });

    expect(closeResult.code).toBe(1008);
    expect(received).toEqual([]);
    expect(sessions.subscribeCallCount).toBe(0);
  });

  test('attaches same-org session via Sec-WebSocket-Protocol and handles I/O', async () => {
    const sessions = new FakeTerminalSessions();
    sessions.add(sessionRecord({ id: 'sess-a', orgId: ORG_A }), 'initial-history');
    const { tickets } = createFakeTickets();
    const port = startWsServer(sessions, tickets, servers);
    const ticket = await makeTicket(ORG_A, ['terminal.open']);
    const protocol = `${TERMINAL_WS_TICKET_PROTOCOL_PREFIX}${ticket}`;

    const messages: Array<{ type: string; data?: string; truncated?: boolean }> = [];
    let negotiatedProtocol = '';

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/api/terminals/sess-a?cols=120&rows=35`, [
        protocol,
      ]);
      ws.addEventListener('open', () => {
        negotiatedProtocol = ws.protocol;
      });
      ws.addEventListener('message', (event) => {
        const parsed = JSON.parse(String(event.data)) as { type: string; data?: string };
        messages.push(parsed);
        if (parsed.type === 'history') {
          ws.send(JSON.stringify({ type: 'in', data: 'echo hi\n' }));
          ws.send(JSON.stringify({ type: 'resize', cols: 132, rows: 50 }));
          sessions.emitData('sess-a', 'live-output');
        } else if (parsed.type === 'out') {
          ws.close();
        }
      });
      ws.addEventListener('close', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
    });

    expect(negotiatedProtocol).toBe(protocol);
    expect(messages).toEqual([
      { type: 'history', data: 'initial-history', truncated: false },
      { type: 'out', data: 'live-output' },
    ]);
    expect(sessions.writeCalls).toEqual([{ sessionId: 'sess-a', data: 'echo hi\n' }]);
    expect(sessions.resizeCalls).toEqual([
      { sessionId: 'sess-a', cols: 120, rows: 35 },
      { sessionId: 'sess-a', cols: 132, rows: 50 },
    ]);
  });

  test('attaches same-org session via legacy ?ticket= query parameter', async () => {
    const sessions = new FakeTerminalSessions();
    sessions.add(sessionRecord({ id: 'sess-q', orgId: ORG_A }), 'query-history');
    const { tickets } = createFakeTickets();
    const port = startWsServer(sessions, tickets, servers);
    const ticket = await makeTicket(ORG_A, ['terminal.open']);

    const messages: Array<{ type: string; data?: string; truncated?: boolean }> = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/api/terminals/sess-q?cols=80&rows=24&ticket=${encodeURIComponent(ticket)}`,
      );
      ws.addEventListener('message', (event) => {
        messages.push(JSON.parse(String(event.data)) as { type: string; data?: string });
        ws.close();
      });
      ws.addEventListener('close', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
    });

    expect(messages).toEqual([{ type: 'history', data: 'query-history', truncated: false }]);
    expect(sessions.resizeCalls).toEqual([{ sessionId: 'sess-q', cols: 80, rows: 24 }]);
  });

  test('read-only attach (ro=1) does not resize terminal and blocks input/resize frames', async () => {
    const sessions = new FakeTerminalSessions();
    sessions.add(sessionRecord({ id: 'sess-ro', orgId: ORG_A }), 'ro-history');
    const { tickets } = createFakeTickets();
    const port = startWsServer(sessions, tickets, servers);
    const ticket = await makeTicket(ORG_A, ['terminal.open:ro']);

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/api/terminals/sess-ro?cols=140&rows=45&ro=1`,
        [`${TERMINAL_WS_TICKET_PROTOCOL_PREFIX}${ticket}`],
      );
      ws.addEventListener('message', () => {
        ws.send(JSON.stringify({ type: 'in', data: 'blocked\n' }));
        ws.send(JSON.stringify({ type: 'resize', cols: 160, rows: 60 }));
        setTimeout(() => ws.close(), 30);
      });
      ws.addEventListener('close', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
    });

    expect(sessions.resizeCalls).toEqual([]);
    expect(sessions.writeCalls).toEqual([]);
  });

  test('read-only session (session.readOnly === true) does not resize even without ro=1', async () => {
    const sessions = new FakeTerminalSessions();
    sessions.add(sessionRecord({ id: 'sess-stream', orgId: ORG_A, readOnly: true }), 'stream-log');
    const { tickets } = createFakeTickets();
    const port = startWsServer(sessions, tickets, servers);
    const ticket = await makeTicket(ORG_A, ['terminal.open']);

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/api/terminals/sess-stream?cols=100&rows=30`,
        [`${TERMINAL_WS_TICKET_PROTOCOL_PREFIX}${ticket}`],
      );
      ws.addEventListener('message', () => {
        ws.send(JSON.stringify({ type: 'in', data: 'blocked\n' }));
        ws.send(JSON.stringify({ type: 'resize', cols: 120, rows: 40 }));
        setTimeout(() => ws.close(), 30);
      });
      ws.addEventListener('close', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
    });

    expect(sessions.resizeCalls).toEqual([]);
    expect(sessions.writeCalls).toEqual([]);
  });

  test('closing WebSocket while admit() is pending does not leak a subscription', async () => {
    const sessions = new FakeTerminalSessions();
    const entry = sessions.add(sessionRecord({ id: 'sess-race', orgId: ORG_A }), 'race-history');
    let releaseVerify!: () => void;
    const verifyGate = new Promise<void>((resolve) => {
      releaseVerify = resolve;
    });
    let verifyStartedResolve!: () => void;
    const verifyStarted = new Promise<void>((resolve) => {
      verifyStartedResolve = resolve;
    });
    const { tickets } = createFakeTickets({
      onVerify: async () => {
        verifyStartedResolve();
        await verifyGate;
      },
    });
    const port = startWsServer(sessions, tickets, servers);
    const ticket = await makeTicket(ORG_A, ['terminal.open']);

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/api/terminals/sess-race`, [
        `${TERMINAL_WS_TICKET_PROTOCOL_PREFIX}${ticket}`,
      ]);
      ws.addEventListener('open', async () => {
        await verifyStarted;
        ws.close();
      });
      ws.addEventListener('close', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
    });

    // Allow the server's onClose handler to run before resolving verify().
    await Bun.sleep(30);
    releaseVerify();
    await Bun.sleep(30);

    expect(sessions.subscribeCallCount).toBe(0);
    expect(entry.dataListeners.size).toBe(0);
    expect(sessions.resizeCalls).toEqual([]);
  });
});
