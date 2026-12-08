import type { PresenceSnapshot } from './presence.ts';

export interface PresenceConnectInput {
  orgId: string;
  actorId: string;
  connectionId: string;
}

export abstract class PresencePort {
  abstract connect(input: PresenceConnectInput): void;
  abstract disconnect(connectionId: string): void;
  abstract snapshot(orgId: string): PresenceSnapshot;
}
