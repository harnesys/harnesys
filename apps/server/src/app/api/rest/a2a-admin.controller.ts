// biome-ignore-all lint/style/noRestrictedImports: A2A admin controller manages tokens in self-contained infra/a2a store
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@harnesys/brix';
import { z } from 'zod';
import { GetAgentUseCase } from '../../application/agents/get-agent.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  A2A_TOKEN_CAPABILITIES,
  type A2ATokenRecord,
  A2ATokenStore,
} from '../../infra/a2a/token-store.ts';
import { DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

export const IssueA2ATokenBodySchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  expiresAt: z
    .string()
    .min(1)
    .refine((value) => !Number.isNaN(Date.parse(value)), 'expiresAt must be an ISO 8601 timestamp')
    .optional(),
  capabilities: z
    .array(z.enum(A2A_TOKEN_CAPABILITIES))
    .min(1)
    .max(A2A_TOKEN_CAPABILITIES.length)
    .optional(),
});
export type IssueA2ATokenBody = z.infer<typeof IssueA2ATokenBodySchema>;

export interface ListA2ATokensResponse {
  tokens: A2ATokenRecord[];
}

export interface IssueA2ATokenResponse {
  token: string;
  record: A2ATokenRecord;
}

export interface RevokeA2ATokenResponse {
  ok: boolean;
}

@Controller('orgs/:orgId/agents/:agentId/a2a-tokens')
@UseGuards(OrgAccessGuard, DeskWriteGuard)
export class A2AAdminController {
  constructor(
    private readonly tokens: A2ATokenStore,
    private readonly getAgent: GetAgentUseCase,
  ) {}

  @Get()
  async list(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
  ): Promise<ListA2ATokensResponse> {
    await this.getAgent.execute({ orgId, agentId });
    return { tokens: await this.tokens.list(orgId, agentId) };
  }

  @Post()
  @HttpCode(201)
  async issue(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @SessionPrincipal() principal: Principal,
    @Body(IssueA2ATokenBodySchema) body: IssueA2ATokenBody,
  ): Promise<IssueA2ATokenResponse> {
    await this.getAgent.execute({ orgId, agentId });
    if (principal.kind !== 'user') {
      throw new ForbiddenException('A2A token issuance requires a user principal');
    }
    const issued = await this.tokens.issue({
      orgId,
      agentId,
      subjectUserId: principal.userId,
      ...(body.label === undefined ? {} : { label: body.label }),
      ...(body.expiresAt === undefined ? {} : { expiresAt: body.expiresAt }),
      ...(body.capabilities === undefined ? {} : { capabilities: body.capabilities }),
    });
    return { token: issued.token, record: issued.record };
  }

  @Delete(':tokenId')
  @HttpCode(200)
  async revoke(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Param('tokenId') tokenId: string,
  ): Promise<RevokeA2ATokenResponse> {
    await this.getAgent.execute({ orgId, agentId });
    return { ok: await this.tokens.revoke(orgId, agentId, tokenId) };
  }
}
