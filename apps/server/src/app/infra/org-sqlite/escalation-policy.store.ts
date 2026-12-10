import { Injectable } from '@harnesys/brix';
import type { EscalationStepInput } from '@harnesys/contracts';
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
import {
  actionColumns,
  actionFromColumns,
  targetColumns,
  targetFromColumns,
} from './escalation-policy-columns.ts';
import {
  decodeEscalationStatusKeys,
  encodeEscalationStatusKeys,
} from './escalation-policy-status-keys.ts';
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
      await this.provider.openOrg(input.orgId);
      const executor = writeExecutorFor(input.orgId);
      const policyId = crypto.randomUUID();
      await executor
        .insertInto('escalation_policies')
        .values({
          id: policyId,
          org_id: input.orgId,
          department_id: input.departmentId,
          board_id: input.boardId ?? null,
          name: input.name,
          event: input.event,
          status_keys: encodeEscalationStatusKeys(input.statuses),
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
      await this.provider.openOrg(input.orgId);
      const executor = writeExecutorFor(input.orgId);
      const set: Partial<EscalationPoliciesTable> = { updated_at: input.now };
      if (input.name !== undefined) {
        set.name = input.name;
      }
      if (input.enabled !== undefined) {
        set.enabled = input.enabled ? 1 : 0;
      }
      if (input.statuses !== undefined) {
        set.status_keys = encodeEscalationStatusKeys(input.statuses);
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
    await this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      await writeExecutorFor(orgId)
        .deleteFrom('escalation_policies')
        .where('org_id', '=', orgId)
        .where('id', '=', policyId)
        .execute();
    });
  }

  async claimSeed(orgId: string, now: string): Promise<boolean> {
    return await this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      const row = await writeExecutorFor(orgId)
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
}

function toPolicy(policy: PolicyRow, steps: readonly StepRow[]): EscalationPolicyRecord {
  return {
    id: policy.id,
    orgId: policy.org_id,
    departmentId: policy.department_id,
    boardId: policy.board_id,
    name: policy.name,
    event: EscalationEventKindSchema.parse(policy.event),
    statusKeys: decodeEscalationStatusKeys(policy.status_keys),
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
