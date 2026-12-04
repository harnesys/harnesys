import { Injectable } from '@harnesys/brix';
import type {
  EscalationAction,
  EscalationActionKind,
  EscalationStepInput,
  EscalationTarget,
  EscalationTargetKind,
} from '@harnesys/contracts';
import { EscalationEventKindSchema } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import {
  type EscalationPolicyCreateInput,
  EscalationPolicyRepositoryPort,
  type EscalationPolicyUpdateInput,
} from '../../domain/escalation/escalation.port.ts';
import type {
  EscalationPolicyRecord,
  EscalationStepRecord,
} from '../../domain/escalation/escalation.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type {
  EscalationPoliciesTable,
  EscalationStepsTable,
  OrgDB,
} from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type PolicyRow = Selectable<EscalationPoliciesTable>;
type StepRow = Selectable<EscalationStepsTable>;

@Injectable()
export class EscalationPolicyStore extends EscalationPolicyRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async list(orgId: string): Promise<EscalationPolicyRecord[]> {
    const session = await this.provider.openOrg(orgId);
    return await this.readPolicies(orgId, this.readExecutor(orgId, session));
  }

  async findById(orgId: string, policyId: string): Promise<EscalationPolicyRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const policies = await this.readPolicies(orgId, this.readExecutor(orgId, session), policyId);
    return policies[0] ?? null;
  }

  async create(input: EscalationPolicyCreateInput): Promise<EscalationPolicyRecord> {
    return await this.transactions.runInTransaction(input.orgId, async () => {
      const session = await this.provider.openOrg(input.orgId);
      const executor = this.writeExecutor(input.orgId, session);
      const policyId = crypto.randomUUID();
      await executor
        .insertInto('escalation_policies')
        .values({
          id: policyId,
          org_id: input.orgId,
          department_id: input.departmentId,
          name: input.name,
          event: input.event,
          enabled: input.enabled ? 1 : 0,
          effective_from: input.effectiveFrom,
          created_at: input.now,
          updated_at: input.now,
        })
        .execute();
      await this.insertSteps(executor, input.orgId, policyId, input.steps);
      const created = await this.readPolicies(input.orgId, executor, policyId);
      const policy = created[0];
      if (policy === undefined) {
        throw new Error(`escalation policy ${policyId} was not stored`);
      }
      return policy;
    });
  }

  async update(input: EscalationPolicyUpdateInput): Promise<EscalationPolicyRecord> {
    return await this.transactions.runInTransaction(input.orgId, async () => {
      const session = await this.provider.openOrg(input.orgId);
      const executor = this.writeExecutor(input.orgId, session);
      const set: Partial<EscalationPoliciesTable> = { updated_at: input.now };
      if (input.name !== undefined) {
        set.name = input.name;
      }
      if (input.enabled !== undefined) {
        set.enabled = input.enabled ? 1 : 0;
      }
      if (input.effectiveFrom !== undefined) {
        set.effective_from = input.effectiveFrom;
      }
      await executor
        .updateTable('escalation_policies')
        .set(set)
        .where('org_id', '=', input.orgId)
        .where('id', '=', input.policyId)
        .execute();
      if (input.steps !== undefined) {
        await executor
          .deleteFrom('escalation_steps')
          .where('org_id', '=', input.orgId)
          .where('policy_id', '=', input.policyId)
          .execute();
        await this.insertSteps(executor, input.orgId, input.policyId, input.steps);
      }
      const updated = await this.readPolicies(input.orgId, executor, input.policyId);
      const policy = updated[0];
      if (policy === undefined) {
        throw new Error(`escalation policy ${input.policyId} was not found after update`);
      }
      return policy;
    });
  }

  async delete(orgId: string, policyId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('escalation_policies')
      .where('org_id', '=', orgId)
      .where('id', '=', policyId)
      .execute();
  }

  async claimSeed(orgId: string, now: string): Promise<boolean> {
    return await this.transactions.runInTransaction(orgId, async () => {
      const session = await this.provider.openOrg(orgId);
      const row = await this.writeExecutor(orgId, session)
        .insertInto('escalation_seed_state')
        .values({ org_id: orgId, seeded_at: now })
        .onConflict((conflict) => conflict.columns(['org_id']).doNothing())
        .returning('org_id')
        .executeTakeFirst();
      return row !== undefined;
    });
  }

  private async insertSteps(
    executor: OrgExecutor,
    orgId: string,
    policyId: string,
    steps: readonly EscalationStepInput[],
  ): Promise<void> {
    if (steps.length === 0) {
      return;
    }
    await executor
      .insertInto('escalation_steps')
      .values(
        steps.map((step, position) => {
          const target = targetColumns(step.target);
          const action = actionColumns(step.action);
          return {
            id: crypto.randomUUID(),
            org_id: orgId,
            policy_id: policyId,
            position,
            after_minutes: step.afterMinutes,
            target_kind: target.targetKind,
            target_id: target.targetId,
            action_kind: action.actionKind,
            action_config: JSON.stringify(action.actionConfig),
          };
        }),
      )
      .execute();
  }

  private async readPolicies(
    orgId: string,
    executor: OrgExecutor,
    policyId?: string,
  ): Promise<EscalationPolicyRecord[]> {
    let policyQuery = executor
      .selectFrom('escalation_policies')
      .selectAll()
      .where('org_id', '=', orgId);
    if (policyId !== undefined) {
      policyQuery = policyQuery.where('id', '=', policyId);
    }
    const policyRows = await policyQuery
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .execute();
    if (policyRows.length === 0) {
      return [];
    }
    const policyIds = policyRows.map((row) => row.id);
    const stepRows = await executor
      .selectFrom('escalation_steps')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('policy_id', 'in', policyIds)
      .orderBy('position', 'asc')
      .execute();
    const stepsByPolicy = new Map<string, StepRow[]>();
    for (const step of stepRows) {
      const list = stepsByPolicy.get(step.policy_id) ?? [];
      list.push(step);
      stepsByPolicy.set(step.policy_id, list);
    }
    return policyRows.map((policy) => toPolicy(policy, stepsByPolicy.get(policy.id) ?? []));
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return writeExecutorFor(orgId, session);
  }
}

function toPolicy(policy: PolicyRow, steps: readonly StepRow[]): EscalationPolicyRecord {
  return {
    id: policy.id,
    orgId: policy.org_id,
    departmentId: policy.department_id,
    name: policy.name,
    event: EscalationEventKindSchema.parse(policy.event),
    enabled: policy.enabled !== 0,
    effectiveFrom: policy.effective_from,
    createdAt: policy.created_at,
    updatedAt: policy.updated_at,
    steps: steps.map(toStep),
  };
}

function toStep(step: StepRow): EscalationStepRecord {
  return {
    id: step.id,
    orgId: step.org_id,
    policyId: step.policy_id,
    position: step.position,
    afterMinutes: step.after_minutes,
    target: targetFromColumns(step.target_kind, step.target_id),
    action: actionFromColumns(step.action_kind, step.action_config),
  };
}

function targetColumns(target: EscalationTarget): {
  targetKind: EscalationTargetKind;
  targetId: string | null;
} {
  switch (target.kind) {
    case 'department-lead':
    case 'department-members':
      return { targetKind: target.kind, targetId: target.departmentId };
    case 'lead-chain':
      return { targetKind: target.kind, targetId: target.departmentId ?? null };
    case 'org-role':
      return { targetKind: target.kind, targetId: target.role };
    case 'actor':
      return { targetKind: target.kind, targetId: target.actorId };
    case 'subject-lead':
    case 'assignee':
    case 'assignee-department-lead':
      return { targetKind: target.kind, targetId: null };
  }
}

function targetFromColumns(kind: string, targetId: string | null): EscalationTarget {
  switch (kind) {
    case 'department-lead':
      return targetFromDepartment(kind, targetId);
    case 'department-members':
      return targetFromDepartment(kind, targetId);
    case 'lead-chain':
      return { kind: 'lead-chain', departmentId: targetId };
    case 'org-role':
      return { kind: 'org-role', role: orgRoleOf(targetId) };
    case 'actor':
      return { kind: 'actor', actorId: requiredTargetId(kind, targetId) };
    case 'subject-lead':
      return { kind: 'subject-lead' };
    case 'assignee':
      return { kind: 'assignee' };
    case 'assignee-department-lead':
      return { kind: 'assignee-department-lead' };
    default:
      throw new Error(`unknown escalation target kind: ${kind}`);
  }
}

function targetFromDepartment(
  kind: 'department-lead' | 'department-members',
  targetId: string | null,
): EscalationTarget {
  const departmentId = requiredTargetId(kind, targetId);
  return kind === 'department-lead'
    ? { kind: 'department-lead', departmentId }
    : { kind: 'department-members', departmentId };
}

function orgRoleOf(targetId: string | null): 'owner' | 'admin' {
  if (targetId === 'owner' || targetId === 'admin') {
    return targetId;
  }
  throw new Error(`escalation org-role target has an invalid role: ${targetId ?? 'null'}`);
}

function requiredTargetId(kind: string, targetId: string | null): string {
  if (targetId === null) {
    throw new Error(`escalation target ${kind} is missing target_id`);
  }
  return targetId;
}

function actionColumns(action: EscalationAction): {
  actionKind: EscalationActionKind;
  actionConfig: Record<string, string>;
} {
  return action.kind === 'set_status'
    ? { actionKind: action.kind, actionConfig: { statusKey: action.statusKey } }
    : { actionKind: action.kind, actionConfig: {} };
}

function actionFromColumns(kind: string, actionConfig: string): EscalationAction {
  if (kind === 'notify') {
    return { kind: 'notify' };
  }
  if (kind === 'assign') {
    return { kind: 'assign' };
  }
  if (kind === 'set_status') {
    const config = parseActionConfig(actionConfig);
    const statusKey = config.statusKey;
    if (typeof statusKey !== 'string' || statusKey.length === 0) {
      throw new Error('escalation set_status action is missing statusKey');
    }
    return { kind: 'set_status', statusKey };
  }
  throw new Error(`unknown escalation action kind: ${kind}`);
}

function parseActionConfig(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}
