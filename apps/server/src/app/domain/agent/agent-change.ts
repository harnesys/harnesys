import { DomainException, ForbiddenException } from '@harnesys/brix';
import type {
  AgentChangeDiff,
  AgentChangeOperation,
  AgentChangeStatus,
  AgentChangeSummary,
  CapabilityDelta,
} from 'harnesys';

export const AGENT_CHANGE_LIST_DEFAULT_LIMIT = 100;
export const AGENT_CHANGE_LIST_MAX_LIMIT = 500;
export const AGENT_CHANGE_APPROVAL_TTL_MS = 72 * 60 * 60 * 1000;

export interface AgentChangeRecord extends AgentChangeSummary {
  orgId: string;
  actorKind: string;
  actorId: string;
  runId: string | null;
  threadId: string | null;
  revertOf?: string | null;
}

export interface AgentChangeInsert {
  id: string;
  orgId: string;
  agentId: string;
  actorKind: string;
  actorId: string;
  runId: string | null;
  threadId: string | null;
  operation: AgentChangeOperation;
  status: AgentChangeStatus;
  reason: string;
  diff: AgentChangeDiff;
  capabilityDelta: CapabilityDelta;
  approvalId: string | null;
  expiresAt: string | null;
  requestedAt: string;
  appliedAt: string | null;
  revertedAt: string | null;
  revertOf: string | null;
}

export interface AgentChangeListFilter {
  agentId?: string;
  status?: AgentChangeStatus;
  limit?: number;
}

export class SelfAdministrationDisabledException extends ForbiddenException {
  constructor() {
    super(
      'self-administration is disabled for this agent; enable it in the agent settings to change its own capabilities through agent_change_set',
    );
  }
}

export class AgentChangeConflictException extends DomainException {
  constructor(message: string, details?: unknown) {
    super('AGENT_CHANGE_CONFLICT', message, details, 409);
  }
}
