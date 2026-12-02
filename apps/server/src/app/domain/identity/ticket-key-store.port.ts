export abstract class TicketKeyStore {
  abstract get(orgId: string): Promise<string | null>;
  abstract ensure(orgId: string): Promise<string>;
  abstract rotate(orgId: string): Promise<string>;
}
