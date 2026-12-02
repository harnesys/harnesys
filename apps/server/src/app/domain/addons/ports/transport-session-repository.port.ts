import type { TransportSessionPatch, TransportSessionRow } from '../transport-session.ts';

export abstract class AddonTransportSessionRepositoryPort {
  abstract find(
    orgId: string,
    threadId: string,
    runId: string,
    addonId: string,
  ): Promise<TransportSessionRow | null>;

  abstract findParked(
    orgId: string,
    addonId: string,
    externalChatId: string,
  ): Promise<TransportSessionRow | null>;

  abstract open(row: TransportSessionRow): Promise<void>;

  abstract listOpen(): Promise<TransportSessionRow[]>;

  abstract patch(
    orgId: string,
    threadId: string,
    runId: string,
    addonId: string,
    patch: TransportSessionPatch,
  ): Promise<void>;

  abstract removeAddon(orgId: string, addonId: string): Promise<void>;

  abstract rememberOutbound(orgId: string, addonId: string, messageId: string): Promise<void>;

  abstract isOutbound(orgId: string, addonId: string, messageId: string): Promise<boolean>;
}
