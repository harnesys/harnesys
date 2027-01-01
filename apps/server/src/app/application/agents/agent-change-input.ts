import type { ApprovalOption } from '@harnesys/contracts';
import type {
  AgentBudget,
  AgentChangeContext,
  AgentChangeDiff,
  AgentChangeSetChanges,
  CapabilityDelta,
  ExposurePolicy,
  PermissionMap,
  ToolExposure,
  ToolGuardRule,
} from 'harnesys';
import { canonicalToolNames, isToolPolicyKey, validateToolGuardRules } from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  AgentNotFoundException,
  AgentValidationException,
} from '../../domain/agent/agent.error.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { AgentChangeInsert, AgentChangeRecord } from '../../domain/agent/agent-change.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { parseExposureMap } from '../../domain/agent/agent-pack-config.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { OrgAudit, type OrgAuditRow } from '../../domain/fleet/org-audit.port.ts';
import type { ApprovalRequester } from '../approvals/approval-request.service.ts';

export interface AgentChangeSupportDeps {
  orgId: string;
  approvals: ApprovalRequester;
  changes: AgentChangeStorePort;
  audit: OrgAudit;
  now?: () => Date;
}

export interface AgentChangeApprovalRequestInput {
  context: AgentChangeContext;
  target: AgentRecord;
  caller: AgentRecord;
  changeId: string;
  reason: string;
  diff: AgentChangeDiff;
  delta: CapabilityDelta;
  expiresAt: string;
  targetActorId?: string | null;
  question?: string;
}

export class AgentChangeSupport {
  constructor(private readonly deps: AgentChangeSupportDeps) {}

  async requestApproval(input: AgentChangeApprovalRequestInput): Promise<ApprovalRecord> {
    const { context, target, caller, changeId, reason, diff, delta, expiresAt } = input;
    if (context.runId === null) {
      throw new AgentValidationException(
        'agent change approval requires an active run; retry from an agent run',
      );
    }
    const options: ApprovalOption[] = ['approve', 'deny'];
    const outcome = await this.deps.approvals.request(this.deps.orgId, {
      runId: context.runId,
      agentId: target.id,
      threadId: context.threadId,
      interruptId: changeId,
      kind: 'agent_change',
      question:
        input.question ?? `Agent "${caller.name}" requests a change to "${target.name}": ${reason}`,
      options,
      context: {
        source: 'agent_change',
        change: {
          changeId,
          diff,
          capabilityDelta: delta,
          reason,
          requestedBy: { agentId: caller.id, name: caller.name },
          expiresAt,
        },
      },
      ...(input.targetActorId === undefined || input.targetActorId === null
        ? {}
        : { targetActorId: input.targetActorId }),
    });
    return outcome.approval;
  }

  async insert(change: AgentChangeInsert): Promise<AgentChangeRecord> {
    return await this.deps.changes.insert(this.deps.orgId, change);
  }

  async audit(
    context: AgentChangeContext,
    action: string,
    resource: string,
    result = 'ok',
  ): Promise<void> {
    const row: OrgAuditRow = {
      id: crypto.randomUUID(),
      at: this.now().toISOString(),
      actorKind: 'agent',
      actorId: context.callerAgentId,
      viaNodeId: null,
      action,
      resource,
      result,
    };
    await this.deps.audit.append(this.deps.orgId, row);
  }

  now(): Date {
    return this.deps.now?.() ?? new Date();
  }
}

export async function resolveAgentTarget(
  agents: AgentRegistryPort,
  orgId: string,
  query: string,
): Promise<AgentRecord> {
  const trimmed = query.trim();
  if (trimmed === '') {
    throw new AgentValidationException('agentId is required');
  }
  const byId = await agents.findById(orgId, trimmed);
  if (byId !== undefined) {
    return byId;
  }
  const byName = await agents.findByName(orgId, trimmed);
  if (byName !== undefined) {
    return byName;
  }
  const matches = (await agents.list(orgId)).filter((agent) => agent.id.startsWith(trimmed));
  if (matches.length === 1) {
    const only = matches[0];
    if (only !== undefined) {
      return only;
    }
  }
  if (matches.length > 1) {
    throw new AgentValidationException(
      `agent id prefix is ambiguous: ${trimmed}; matches ${matches.map((agent) => agent.id).join(', ')}`,
    );
  }
  throw new AgentNotFoundException(trimmed);
}

export async function requireAgentCaller(
  agents: AgentRegistryPort,
  orgId: string,
  callerAgentId: string,
): Promise<AgentRecord> {
  const caller = await agents.findById(orgId, callerAgentId);
  if (caller === undefined) {
    throw new AgentNotFoundException(callerAgentId);
  }
  return caller;
}

export async function requireActiveOwner(
  actors: ActorDirectoryPort,
  orgId: string,
  target: AgentRecord,
): Promise<string> {
  if (target.ownerActorId === null) {
    throw new AgentValidationException(
      `agent "${target.name}" has no owner; set one with org_agent_owner_set before requesting a change to it`,
    );
  }
  const owner = await actors.findById(orgId, target.ownerActorId);
  if (owner === null || owner.kind !== 'user' || owner.status !== 'active') {
    throw new AgentValidationException(
      `agent "${target.name}" owner ${target.ownerActorId} is not an active person; set an active owner with org_agent_owner_set before requesting a change to it`,
    );
  }
  return owner.id;
}

export function requireReason(reason: string): string {
  const trimmed = reason.trim();
  if (trimmed.length === 0 || trimmed.length > 1000) {
    throw new AgentValidationException('agent change reason is required and must be 1..1000 chars');
  }
  return trimmed;
}

export function requireNonEmptyChanges(changes: AgentChangeSetChanges): void {
  const defined = Object.values(changes).filter((value) => value !== undefined);
  if (defined.length === 0) {
    throw new AgentValidationException('agent change set requires at least one change');
  }
}

export function canonicalTools(tools: readonly string[], label: string): string[] {
  const parsed = canonicalToolNames([...tools]);
  if ('error' in parsed) {
    throw new AgentValidationException(`${label} ${parsed.error}`);
  }
  return parsed.tools;
}

export function uniqueStrings(values: readonly string[], label: string): string[] {
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed === '') {
      throw new AgentValidationException(`${label} must not contain empty names`);
    }
    if (!result.includes(trimmed)) {
      result.push(trimmed);
    }
  }
  return result;
}

export function validateBudget(budget: AgentBudget | null): AgentBudget | null {
  if (budget === null) {
    return null;
  }
  if (typeof budget !== 'object' || Array.isArray(budget)) {
    throw new AgentValidationException('budget must be an object or null');
  }
  return budget;
}

export function validatePermissions(permissions: PermissionMap): PermissionMap {
  if (typeof permissions !== 'object' || permissions === null || Array.isArray(permissions)) {
    throw new AgentValidationException(
      'permissions must be an object mapping tool:<toolName> or tool:<toolName>:<action> to allow|ask|deny',
    );
  }
  const result: PermissionMap = {};
  for (const [rawKey, gate] of Object.entries(permissions)) {
    const key = rawKey.trim();
    if (!isToolPolicyKey(key)) {
      throw new AgentValidationException(
        `permissions.${rawKey} is not a tool policy key; use tool:<toolName> or tool:<toolName>:<action> (legacy operation permissions such as fs.write are not supported)`,
      );
    }
    if (gate !== 'allow' && gate !== 'ask' && gate !== 'deny') {
      throw new AgentValidationException(`permissions.${key} must be allow, ask or deny`);
    }
    result[key] = gate;
  }
  return result;
}

export function validateGuards(guards: unknown, field = 'guards'): ToolGuardRule[] {
  const parsed = validateToolGuardRules(guards, field);
  if ('error' in parsed) {
    throw new AgentValidationException(parsed.error);
  }
  return parsed.rules;
}

export function validateConfigPermissions(config: Record<string, unknown>): void {
  for (const key of ['permissionsJson', 'permissions']) {
    const raw = config[key];
    if (raw !== undefined && raw !== null) {
      validatePermissions(raw as PermissionMap);
    }
  }
}

export function validateConfigGuards(config: Record<string, unknown>): void {
  for (const key of ['guardsJson', 'guards']) {
    const raw = config[key];
    if (raw !== undefined && raw !== null) {
      validateGuards(raw, key);
    }
  }
}

export function validateBooleanRecord(
  value: Record<string, boolean>,
  label: string,
): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'boolean') {
      throw new AgentValidationException(`${label}.${key} must be boolean`);
    }
    result[key] = entry;
  }
  return result;
}

export function validateSourceLevels(
  value: Record<string, 'read' | 'edit'>,
): Record<string, 'read' | 'edit'> {
  const result: Record<string, 'read' | 'edit'> = {};
  for (const [key, level] of Object.entries(value)) {
    if (level !== 'read' && level !== 'edit') {
      throw new AgentValidationException(`sourceLevels.${key} must be read|edit`);
    }
    result[key] = level;
  }
  return result;
}

export function exposureMapOf(config: Record<string, unknown>): Record<string, ToolExposure> {
  return parseExposureMap(config.exposureJson).exposure;
}

export function assignExposure(
  target: AgentRecord,
  policy: ExposurePolicy,
  after: Record<string, unknown>,
): void {
  const direct =
    policy.direct === undefined ? [] : canonicalTools(policy.direct, 'exposure.direct');
  const deferred =
    policy.deferred === undefined ? [] : canonicalTools(policy.deferred, 'exposure.deferred');
  const deferredSet = new Set(deferred);
  const overlap = direct.find((name) => deferredSet.has(name));
  if (overlap !== undefined) {
    throw new AgentValidationException(
      `exposure names cannot be both direct and deferred: ${overlap}`,
    );
  }
  const map = exposureMapOf(target.config);
  for (const name of direct) {
    map[name] = 'direct';
  }
  for (const name of deferred) {
    map[name] = 'deferred';
  }
  if (direct.length + deferred.length > 0) {
    after.exposureJson = Object.keys(map).length > 0 ? map : null;
  }
  if (policy.default !== undefined) {
    after.exposureDefault = policy.default;
  }
}
