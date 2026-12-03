import { Inject, Injectable, Logger } from '@harnesys/brix';
import type {
  CreateEscalationPolicyBody,
  EscalationEventKind,
  UpdateEscalationPolicyBody,
} from '@harnesys/contracts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import {
  EscalationInvalidStep,
  EscalationPolicyNotFound,
} from '../../domain/escalation/escalation.error.ts';
import { EscalationPolicyRepositoryPort } from '../../domain/escalation/escalation.port.ts';
import type { EscalationPolicyRecord } from '../../domain/escalation/escalation.ts';
import { validateEscalationSteps } from '../../domain/escalation/escalation-policy.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { DEFAULT_ESCALATION_POLICIES } from './escalation-defaults.ts';

@Injectable()
export class EscalationPolicyService {
  private readonly log: Logger;

  constructor(
    private readonly policies: EscalationPolicyRepositoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly transactions: OrgTransactionPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('escalation-policy');
  }

  async listWithDefaults(
    orgId: string,
    now = new Date().toISOString(),
  ): Promise<EscalationPolicyRecord[]> {
    await this.ensureDefaults(orgId, now);
    return await this.policies.list(orgId);
  }

  async ensureDefaults(orgId: string, now = new Date().toISOString()): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      const claimed = await this.policies.claimSeed(orgId, now);
      if (!claimed) {
        return;
      }
      const existing = await this.policies.list(orgId);
      const existingOrgEvents = new Set(
        existing.filter((policy) => policy.departmentId === null).map((policy) => policy.event),
      );
      let seeded = 0;
      for (const policy of DEFAULT_ESCALATION_POLICIES) {
        if (existingOrgEvents.has(policy.event)) {
          continue;
        }
        await this.policies.create({
          orgId,
          departmentId: null,
          name: policy.name,
          event: policy.event,
          enabled: true,
          effectiveFrom: now,
          steps: policy.steps,
          now,
        });
        seeded += 1;
      }
      this.log.info({ orgId, policies: seeded }, 'escalation.defaults');
    });
  }

  async create(
    orgId: string,
    body: CreateEscalationPolicyBody,
    now = new Date().toISOString(),
  ): Promise<EscalationPolicyRecord> {
    const departmentId = body.departmentId ?? null;
    await this.requireDepartment(orgId, departmentId);
    validateEscalationSteps(body.event, body.steps);
    await this.assertScopeFree(orgId, departmentId, body.event);
    return await this.policies.create({
      orgId,
      departmentId,
      name: body.name,
      event: body.event,
      enabled: body.enabled,
      effectiveFrom: now,
      steps: body.steps,
      now,
    });
  }

  async update(
    orgId: string,
    policyId: string,
    body: UpdateEscalationPolicyBody,
    now = new Date().toISOString(),
  ): Promise<EscalationPolicyRecord> {
    const current = await this.policies.findById(orgId, policyId);
    if (current === null) {
      throw new EscalationPolicyNotFound(policyId);
    }
    if (body.steps !== undefined) {
      validateEscalationSteps(current.event, body.steps);
    }
    const resetEffectiveFrom = body.steps !== undefined || body.enabled === true;
    return await this.policies.update({
      orgId,
      policyId,
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.enabled === undefined ? {} : { enabled: body.enabled }),
      ...(resetEffectiveFrom ? { effectiveFrom: now } : {}),
      ...(body.steps === undefined ? {} : { steps: body.steps }),
      now,
    });
  }

  async delete(orgId: string, policyId: string): Promise<void> {
    await this.policies.delete(orgId, policyId);
  }

  async requirePolicy(orgId: string, policyId: string): Promise<EscalationPolicyRecord> {
    const policy = await this.policies.findById(orgId, policyId);
    if (policy === null) {
      throw new EscalationPolicyNotFound(policyId);
    }
    return policy;
  }

  async departmentsOf(orgId: string): Promise<DepartmentRecord[]> {
    return await this.departments.list(orgId);
  }

  async findPolicyForEvent(
    orgId: string,
    event: EscalationEventKind,
    departmentId: string | null,
  ): Promise<EscalationPolicyRecord | null> {
    const policies = await this.policies.list(orgId);
    return (
      policies.find(
        (policy) =>
          policy.event === event &&
          (departmentId === null
            ? policy.departmentId === null
            : policy.departmentId === departmentId),
      ) ?? null
    );
  }

  private async requireDepartment(orgId: string, departmentId: string | null): Promise<void> {
    if (departmentId === null) {
      return;
    }
    const department = await this.departments.findById(orgId, departmentId);
    if (department === undefined) {
      throw new EscalationInvalidStep(
        `Unit not found: ${departmentId}; pick an existing unit or leave the policy at org scope`,
        { departmentId },
      );
    }
  }

  private async assertScopeFree(
    orgId: string,
    departmentId: string | null,
    event: EscalationEventKind,
  ): Promise<void> {
    const existing = await this.findPolicyForEvent(orgId, event, departmentId);
    if (existing !== null) {
      throw new EscalationInvalidStep(
        `An escalation policy for ${event} already exists in this scope; edit it instead of creating a second one`,
        { departmentId, event, policyId: existing.id },
      );
    }
  }
}
