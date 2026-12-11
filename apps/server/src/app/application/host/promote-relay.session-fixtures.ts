import {
  type PromoteSession,
  PromoteSessionStore,
} from '../../domain/fleet/promote-session.port.ts';
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';

export class FakeTicketKeys extends TicketKeyStore {
  async get(): Promise<string | null> {
    return null;
  }
  async ensure(orgId: string): Promise<string> {
    return `key:${orgId}`;
  }
  async rotate(orgId: string): Promise<string> {
    return `rotated:${orgId}`;
  }
}

export class FakePromoteSessions extends PromoteSessionStore {
  readonly sessions = new Map<string, PromoteSession>();

  create(session: PromoteSession): void {
    this.sessions.set(session.token, session);
  }
  get(token: string) {
    return this.sessions.get(token) ?? null;
  }
  consume(token: string) {
    const session = this.sessions.get(token) ?? null;
    this.sessions.delete(token);
    return session;
  }
}
