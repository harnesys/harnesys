import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  CreateEscalationPolicyBody,
  EscalationPolicyPreviewQuery,
  EscalationPolicyPreviewResponse,
  EscalationPolicyPublic,
  ListEscalationPoliciesResponse,
  UpdateEscalationPolicyBody,
} from '@harnesys/contracts';
import {
  CreateEscalationPolicyBodySchema,
  EscalationPolicyPreviewQuerySchema,
  UpdateEscalationPolicyBodySchema,
} from '@harnesys/contracts';
import { CreateEscalationPolicyUseCase } from '../../application/escalation/create-escalation-policy.use-case.ts';
import { DeleteEscalationPolicyUseCase } from '../../application/escalation/delete-escalation-policy.use-case.ts';
import { ListEscalationPoliciesUseCase } from '../../application/escalation/list-escalation-policies.use-case.ts';
import { PreviewEscalationPolicyUseCase } from '../../application/escalation/preview-escalation-policy.use-case.ts';
import { UpdateEscalationPolicyUseCase } from '../../application/escalation/update-escalation-policy.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/escalation-policies')
export class EscalationPoliciesController {
  constructor(
    private readonly listPolicies: ListEscalationPoliciesUseCase,
    private readonly createPolicy: CreateEscalationPolicyUseCase,
    private readonly updatePolicy: UpdateEscalationPolicyUseCase,
    private readonly deletePolicy: DeleteEscalationPolicyUseCase,
    private readonly previewPolicy: PreviewEscalationPolicyUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ListEscalationPoliciesResponse> {
    return this.listPolicies.execute({ principal, orgId });
  }

  @Get(':policyId/preview')
  preview(
    @Param('orgId') orgId: string,
    @Param('policyId') policyId: string,
    @SessionPrincipal() principal: Principal,
    @Query(EscalationPolicyPreviewQuerySchema) query: EscalationPolicyPreviewQuery,
  ): Promise<EscalationPolicyPreviewResponse> {
    return this.previewPolicy.execute({
      principal,
      orgId,
      policyId,
      ...(query.issueId === undefined ? {} : { issueId: query.issueId }),
    });
  }

  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateEscalationPolicyBodySchema) body: CreateEscalationPolicyBody,
  ): Promise<EscalationPolicyPublic> {
    return this.createPolicy.execute({ principal, orgId, body });
  }

  @Patch(':policyId')
  update(
    @Param('orgId') orgId: string,
    @Param('policyId') policyId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateEscalationPolicyBodySchema) body: UpdateEscalationPolicyBody,
  ): Promise<EscalationPolicyPublic> {
    return this.updatePolicy.execute({ principal, orgId, policyId, body });
  }

  @Delete(':policyId')
  @HttpCode(204)
  remove(
    @Param('orgId') orgId: string,
    @Param('policyId') policyId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    return this.deletePolicy.execute({ principal, orgId, policyId });
  }
}
