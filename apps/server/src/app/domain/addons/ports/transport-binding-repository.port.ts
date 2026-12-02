export interface AddonTransportBindingRow {
  orgId: string;
  addonId: string;
  provider: string;
  externalChatId: string;
  threadId: string;
  createdAt: string;
}

export abstract class AddonTransportBindingRepositoryPort {
  abstract find(
    orgId: string,
    addonId: string,
    provider: string,
    externalChatId: string,
  ): Promise<AddonTransportBindingRow | null>;

  abstract findByThread(orgId: string, threadId: string): Promise<AddonTransportBindingRow[]>;

  abstract listByAddon(orgId: string, addonId: string): Promise<AddonTransportBindingRow[]>;

  abstract add(row: AddonTransportBindingRow): Promise<void>;

  abstract remove(
    orgId: string,
    addonId: string,
    provider: string,
    externalChatId: string,
  ): Promise<void>;

  abstract removeAddon(orgId: string, addonId: string): Promise<void>;
}
