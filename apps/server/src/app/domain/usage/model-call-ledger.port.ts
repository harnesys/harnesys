import type { UsageKind, UsagePurpose } from '@harnesys/contracts';

export interface ModelCallEntry {
  id?: string;
  kind: UsageKind;
  purpose: UsagePurpose;
  status: 'ok' | 'error';
  model: string;
  modelId?: string | null;
  agentId?: string | null;
  threadId?: string | null;
  runId?: string | null;
  usage?: unknown;
  durationMs?: number;
}

export type ModelCallRecorder = (entry: ModelCallEntry) => Promise<void>;

export abstract class ModelCallLedgerPort {
  abstract record(orgId: string, entry: ModelCallEntry): Promise<void>;
}
