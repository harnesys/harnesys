import type { CapabilityScope } from '../domain/pack.ts';

export interface InboxToolItem {
  id: string;
  kind: string;
  title: string;
  text: string;
  sourceKind: string | null;
  source: string | null;
  sourcePath: string | null;
  sourceUnavailable: boolean;
  createdAt: string;
  readAt: string | null;
  deliveredAt: string | null;
}

export interface InboxToolListInput {
  limit?: number;
  includeRead?: boolean;
}

export interface InboxToolListResult {
  items: InboxToolItem[];
  unread: number;
}

export interface InboxToolAcknowledgeResult {
  acknowledged: number;
}

export interface InboxToolSummary {
  unread: number;
  assignments: number;
  mentions: number;
}

export abstract class InboxToolPort {
  abstract list(scope: CapabilityScope, input?: InboxToolListInput): Promise<InboxToolListResult>;
  abstract acknowledge(
    scope: CapabilityScope,
    ids: readonly string[],
  ): Promise<InboxToolAcknowledgeResult>;
  abstract summary(scope: CapabilityScope): Promise<InboxToolSummary>;
}
