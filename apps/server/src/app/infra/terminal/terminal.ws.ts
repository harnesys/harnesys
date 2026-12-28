import type { Container } from '@harnesys/brix';
import type { WSContext } from 'hono/ws';
import {
  NodeTicketAccess,
  TICKET_HEADER_NAME,
  TICKET_QUERY_NAME,
  type VerifiedNodeTicket,
} from '../../application/identity/node-ticket-access.ts';
import {
  type TerminalDataListener,
  type TerminalExitListener,
  TerminalSessionsPort,
} from '../../domain/terminal/terminal-session.port.ts';
import { upgradeWebSocket } from '../ws/bun-websocket.ts';

export const TERMINAL_WS_TICKET_PROTOCOL_PREFIX = 'harnesys-ticket.';

type ClientMessage = { type: 'in'; data: string } | { type: 'resize'; cols: number; rows: number };

type ServerMessage =
  | { type: 'history'; data: string; truncated: boolean }
  | { type: 'out'; data: string }
  | { type: 'exit'; code: number | null };

function rawOf(ws: WSContext): object {
  return (ws as { raw?: object }).raw ?? ws;
}

function isSocketOpen(ws: WSContext, closed: boolean): boolean {
  if (closed) {
    return false;
  }
  const raw = (ws as { raw?: { readyState?: number } }).raw;
  const readyState = typeof raw?.readyState === 'number' ? raw.readyState : ws.readyState;
  return readyState === 1;
}

export function wsTicketCredentialOf(request: Request): string | null {
  const header = request.headers.get(TICKET_HEADER_NAME);
  if (header?.trim()) {
    return header.trim();
  }
  const protocolHeader = request.headers.get('sec-websocket-protocol');
  if (protocolHeader) {
    for (const part of protocolHeader.split(',')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(TERMINAL_WS_TICKET_PROTOCOL_PREFIX)) {
        const token = trimmed.slice(TERMINAL_WS_TICKET_PROTOCOL_PREFIX.length).trim();
        if (token.length > 0) {
          return token;
        }
      }
    }
  }
  const url = new URL(request.url);
  return url.searchParams.get(TICKET_QUERY_NAME);
}

interface Attachment {
  sessionId: string;
  readonly: boolean;
  unsubscribe: () => void;
}

interface HonoLike {
  get(path: string, handler: unknown): unknown;
}

export function registerTerminalWs(app: HonoLike, container: Container): void {
  const sessions = container.resolve<TerminalSessionsPort>(TerminalSessionsPort);
  const tickets = container.resolve<NodeTicketAccess>(NodeTicketAccess);
  const attachments = new WeakMap<object, Attachment>();

  app.get(
    '/api/terminals/:sessionId',
    upgradeWebSocket((c) => {
      const ticket = wsTicketCredentialOf(c.req.raw);
      const requested = c.req.param('sessionId') ?? '';
      if (!ticket) {
        return rejectedAfterOpen('unauthorized');
      }
      let closed = false;
      const isClosed = () => closed;
      return {
        onOpen: (_evt: unknown, ws: WSContext) => {
          const readonlyAttach = c.req.query('ro') === '1';
          void admit({
            tickets,
            ticket,
            ws,
            requiredActions: readonlyAttach ? ['terminal.open:ro'] : ['terminal.open'],
            isClosed,
            next: (verified) =>
              attach({
                sessions,
                attachments,
                sessionId: requested,
                verifiedOrgId: verified.orgId,
                ws,
                cols: colsOf(c),
                rows: rowsOf(c),
                ro: readonlyAttach,
                isClosed,
              }),
          });
        },
        onMessage: (evt: MessageEvent, ws: WSContext) => {
          onMessage(sessions, attachments, ws, evt.data);
        },
        onClose: (_evt: unknown, ws: WSContext) => {
          closed = true;
          detach(attachments, ws);
        },
      };
    }),
  );
}

function rejectedAfterOpen(reason: string): {
  onOpen: (evt: unknown, ws: WSContext) => void;
} {
  return {
    onOpen: (_evt: unknown, ws: WSContext) => {
      ws.close(1008, reason);
    },
  };
}

async function admit(input: {
  tickets: NodeTicketAccess;
  ticket: string;
  ws: WSContext;
  requiredActions: string[];
  isClosed: () => boolean;
  next: (verified: VerifiedNodeTicket) => void;
}): Promise<void> {
  const { tickets, ticket, ws, requiredActions, isClosed, next } = input;
  let verified: VerifiedNodeTicket;
  try {
    verified = await tickets.verify({
      ticket,
      orgId: null,
      requiredActions,
      nowMs: Date.now(),
    });
  } catch {
    if (!isClosed()) {
      ws.close(1008, 'unauthorized');
    }
    return;
  }
  if (!isSocketOpen(ws, isClosed())) {
    return;
  }
  tickets.consume(verified);
  next(verified);
}

function colsOf(c: { req: { query(name: string): string | undefined } }): number {
  return Number(c.req.query('cols') ?? '80');
}

function rowsOf(c: { req: { query(name: string): string | undefined } }): number {
  return Number(c.req.query('rows') ?? '24');
}

function attach(input: {
  sessions: TerminalSessionsPort;
  attachments: WeakMap<object, Attachment>;
  sessionId: string;
  verifiedOrgId: string;
  ws: WSContext;
  cols: number;
  rows: number;
  ro?: boolean;
  isClosed: () => boolean;
}): void {
  const { sessions, attachments, sessionId, verifiedOrgId, ws, cols, rows, ro, isClosed } = input;
  if (!isSocketOpen(ws, isClosed())) {
    return;
  }
  const session = sessions.get(sessionId);
  if (!session?.orgId || session.orgId !== verifiedOrgId) {
    ws.close(1008, 'terminal session not found');
    return;
  }
  const readonly = ro === true || session.readOnly === true;
  if (!readonly) {
    sessions.resize(sessionId, cols, rows);
  }
  const history = sessions.scrollback(sessionId);
  if (history !== null && history.text.length > 0 && isSocketOpen(ws, isClosed())) {
    ws.send(
      JSON.stringify({
        type: 'history',
        data: history.text,
        truncated: history.truncated,
      } satisfies ServerMessage),
    );
  }
  let exitSent = false;
  const sendExit = (code: number | null): void => {
    if (exitSent) {
      return;
    }
    exitSent = true;
    if (isSocketOpen(ws, isClosed())) {
      ws.send(JSON.stringify({ type: 'exit', code } satisfies ServerMessage));
    }
  };
  if (session.exited) {
    sendExit(session.exitCode);
  }
  if (!isSocketOpen(ws, isClosed())) {
    return;
  }
  const onData: TerminalDataListener = (chunk) => {
    if (isSocketOpen(ws, isClosed())) {
      ws.send(JSON.stringify({ type: 'out', data: chunk } satisfies ServerMessage));
    }
  };
  const onExit: TerminalExitListener = (code) => sendExit(code);
  const unsubscribe = sessions.subscribe(sessionId, onData, onExit);
  if (!unsubscribe) {
    if (!isClosed()) {
      ws.close(1011, 'failed to attach');
    }
    return;
  }
  if (!isSocketOpen(ws, isClosed())) {
    unsubscribe();
    return;
  }
  attachments.set(rawOf(ws), {
    sessionId,
    readonly,
    unsubscribe,
  });
}

function onMessage(
  sessions: TerminalSessionsPort,
  attachments: WeakMap<object, Attachment>,
  ws: WSContext,
  data: unknown,
): void {
  const attachment = attachments.get(rawOf(ws));
  if (!attachment || typeof data !== 'string') {
    return;
  }
  let message: ClientMessage;
  try {
    message = JSON.parse(data) as ClientMessage;
  } catch {
    return;
  }
  if (message.type === 'in') {
    if (attachment.readonly) {
      return;
    }
    if (typeof message.data === 'string') {
      sessions.write(attachment.sessionId, message.data);
    }
    return;
  }
  if (message.type === 'resize') {
    if (attachment.readonly) {
      return;
    }
    if (typeof message.cols === 'number' && typeof message.rows === 'number') {
      sessions.resize(attachment.sessionId, message.cols, message.rows);
    }
  }
}

function detach(attachments: WeakMap<object, Attachment>, ws: WSContext): void {
  const attachment = attachments.get(rawOf(ws));
  if (!attachment) {
    return;
  }
  attachment.unsubscribe();
  attachments.delete(rawOf(ws));
}
