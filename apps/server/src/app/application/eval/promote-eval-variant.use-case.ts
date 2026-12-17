import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  AgentLevel,
  CreateAgentBody,
  PromoteEvalVariantResponse,
  UpdateAgentBody,
} from '@harnesys/contracts';
import { PromoteEvalVariantBodySchema } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import { assertCanPromoteVariant } from '../../domain/eval/eval-lab-policy.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import type { EvalVariant } from '../../domain/eval/eval-variant.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  localModeIdsOf,
  validateDefaultModeId,
  validateExecutionProfileId,
} from '../agents/agent.helpers.ts';
import { validateModeDefinitions } from '../agents/agent-change-modes.ts';
import { CreateAgentUseCase } from '../agents/create-agent.use-case.ts';
import { UpdateAgentUseCase } from '../agents/update-agent.use-case.ts';
import { ListOrgSkillsUseCase } from '../skills/list-org-skills.use-case.ts';
import { validateRequestedSkills } from '../skills/requested-skills.ts';
import { loadEvalVariant } from './eval-variant.helpers.ts';

export type PromoteEvalVariantTarget =
  | { kind: 'existing'; agentId: string }
  | {
      kind: 'new';
      name: string;
      role?: string;
      level?: AgentLevel;
      departmentId?: string | null;
    };

export interface PromoteEvalVariantRequest {
  orgId: string;
  variantId: string;
  principal: UserPrincipal;
  target: PromoteEvalVariantTarget;
  confirm: boolean;
}

@Injectable()
export class PromoteEvalVariantUseCase {
  constructor(
    private readonly variants: EvalVariantRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly updateAgent: UpdateAgentUseCase,
    private readonly createAgent: CreateAgentUseCase,
    private readonly transactions: OrgTransactionPort,
    private readonly modePresets: ModePresetRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly listOrgSkills: ListOrgSkillsUseCase,
  ) {}

  async execute(request: PromoteEvalVariantRequest): Promise<PromoteEvalVariantResponse> {
    assertUserPromotionAccess(request.principal, request.orgId);
    const parsedBody = PromoteEvalVariantBodySchema.safeParse({
      target: request.target,
      confirm: request.confirm,
    });
    if (!parsedBody.success) {
      throw new EvalLabValidation('promotion_invalid', { issues: parsedBody.error.issues });
    }
    const body = parsedBody.data;
    const variant = await loadEvalVariant(this.variants, request.orgId, request.variantId);
    assertCanPromoteVariant(body, variant.snapshot);
    await this.validateSnapshotTargets(request.orgId, variant);
    const promotionId = crypto.randomUUID();
    const now = new Date().toISOString();
    return await this.transactions.runInTransaction(
      request.orgId,
      async () => {
        if (body.target.kind === 'existing') {
          await this.assertExistingTarget(request.orgId, body.target.agentId);
          const updated = await this.updateAgent.execute({
            orgId: request.orgId,
            agentId: body.target.agentId,
            body: updateBodyFromSnapshot(variant),
            principal: request.principal,
          });
          await this.recordPromotion(request.orgId, {
            id: promotionId,
            variantId: variant.id,
            targetKind: 'existing',
            targetAgentId: updated.id,
            createdAgentId: null,
            promotedByUserId: request.principal.userId,
            createdAt: now,
          });
          return { variantId: variant.id, agentId: updated.id, promotionId };
        }
        const created = await this.createAgent.execute({
          orgId: request.orgId,
          body: createBodyFromSnapshot(variant, body.target),
          principal: request.principal,
        });
        await this.recordPromotion(request.orgId, {
          id: promotionId,
          variantId: variant.id,
          targetKind: 'new',
          targetAgentId: null,
          createdAgentId: created.id,
          promotedByUserId: request.principal.userId,
          createdAt: now,
        });
        return { variantId: variant.id, agentId: created.id, promotionId };
      },
      'eval promote variant',
    );
  }

  private async validateSnapshotTargets(orgId: string, variant: EvalVariant): Promise<void> {
    const snapshot = variant.snapshot;
    await validateDefaultModeId(this.modePresets, orgId, snapshot.defaultModeId, [
      ...localModeIdsOf(snapshot.config),
    ]);
    if (snapshot.config.modesJson !== undefined && snapshot.config.modesJson !== null) {
      validateModeDefinitions(snapshot.config.modesJson);
    }
    await validateExecutionProfileId(this.profiles, orgId, snapshot.executionProfileId);
    if (snapshot.skills.length > 0) {
      const catalog = await this.listOrgSkills.execute({ orgId });
      const check = validateRequestedSkills({
        requested: snapshot.skills,
        catalog: catalog.skills,
      });
      if ('error' in check) {
        throw new EvalLabValidation('promotion_skills_invalid', { error: check.error });
      }
    }
  }

  private async assertExistingTarget(orgId: string, agentId: string): Promise<void> {
    const target = await this.agents.findById(orgId, agentId);
    if (target === undefined || target.config.__evalLab !== undefined) {
      throw new EvalLabValidation('promotion_target_not_found', { agentId });
    }
  }

  private recordPromotion(
    orgId: string,
    input: {
      id: string;
      variantId: string;
      targetKind: 'existing' | 'new';
      targetAgentId: string | null;
      createdAgentId: string | null;
      promotedByUserId: string;
      createdAt: string;
    },
  ): Promise<void> {
    return this.variants.insertPromotion(orgId, input);
  }
}

function assertUserPromotionAccess(principal: UserPrincipal, orgId: string): void {
  if (
    principal.kind !== 'user' ||
    !authorize(principal, 'desk.write', { orgId }) ||
    !authorize(principal, 'agent.manage', { orgId })
  ) {
    throw new ForbiddenException(
      'variant promotion requires a user principal with desk.write and agent.manage',
    );
  }
}

function updateBodyFromSnapshot(variant: EvalVariant): UpdateAgentBody {
  const snapshot = variant.snapshot;
  return {
    role: snapshot.role,
    instructions: snapshot.instructions,
    budgetUsdDaily: snapshot.budgetUsdDaily,
    level: snapshot.level,
    parentId: snapshot.parentId,
    executionProfileId: snapshot.executionProfileId,
    sharedSourceIds: snapshot.sharedSourceIds,
    sourceLevels: snapshot.sourceLevels,
    secretNames: snapshot.secretNames,
    skills: snapshot.skills,
    mcpServers: snapshot.mcpServers,
    enabledPlugins: snapshot.enabledPlugins,
    defaultModeId: snapshot.defaultModeId,
    defaultWorkspaceRef: snapshot.defaultWorkspaceRef,
    config: snapshot.config,
    hooks: snapshot.hooks,
  };
}

function createBodyFromSnapshot(
  variant: EvalVariant,
  target: Extract<PromoteEvalVariantTarget, { kind: 'new' }>,
): CreateAgentBody {
  const snapshot = variant.snapshot;
  return {
    name: target.name,
    role: target.role ?? snapshot.role,
    level: target.level ?? snapshot.level,
    instructions: snapshot.instructions,
    budgetUsdDaily: snapshot.budgetUsdDaily,
    parentId: snapshot.parentId,
    ...(target.departmentId === undefined ? {} : { departmentId: target.departmentId }),
    executionProfileId: snapshot.executionProfileId,
    sharedSourceIds: snapshot.sharedSourceIds,
    sourceLevels: snapshot.sourceLevels,
    secretNames: snapshot.secretNames,
    skills: snapshot.skills,
    mcpServers: snapshot.mcpServers,
    enabledPlugins: snapshot.enabledPlugins,
    defaultModeId: snapshot.defaultModeId,
    defaultWorkspaceRef: snapshot.defaultWorkspaceRef,
    config: snapshot.config,
    hooks: snapshot.hooks,
  };
}
