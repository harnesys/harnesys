import { Controller, Delete, ForbiddenException, Get, HttpCode, Param, Post } from '@harnesys/brix';
import type { IssueIdentityLinkCodeResponse, ListIdentityLinksResponse } from '@harnesys/contracts';
import { IdentityProviderSchema } from '@harnesys/contracts';
import { CreateIdentityLinkCodeUseCase } from '../../application/identity/create-identity-link-code.use-case.ts';
import { ListIdentityLinksUseCase } from '../../application/identity/list-identity-links.use-case.ts';
import { UnlinkIdentityUseCase } from '../../application/identity/unlink-identity.use-case.ts';
import type { Principal, UserPrincipal } from '../../domain/identity/principal.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@Controller('identity/links')
export class IdentityLinksController {
  constructor(
    private readonly listLinks: ListIdentityLinksUseCase,
    private readonly createCode: CreateIdentityLinkCodeUseCase,
    private readonly unlinkIdentity: UnlinkIdentityUseCase,
  ) {}

  @Get()
  async list(@SessionPrincipal() principal: Principal): Promise<ListIdentityLinksResponse> {
    return await this.listLinks.execute({ userId: userOf(principal).userId });
  }

  @Post(':provider/code')
  @HttpCode(201)
  async issueCode(
    @SessionPrincipal() principal: Principal,
    @Param('provider') provider: string,
  ): Promise<IssueIdentityLinkCodeResponse> {
    return await this.createCode.execute({
      userId: userOf(principal).userId,
      provider: IdentityProviderSchema.parse(provider),
    });
  }

  @Delete(':provider')
  @HttpCode(204)
  async unlink(
    @SessionPrincipal() principal: Principal,
    @Param('provider') provider: string,
  ): Promise<void> {
    await this.unlinkIdentity.execute({
      userId: userOf(principal).userId,
      provider: IdentityProviderSchema.parse(provider),
    });
  }
}

function userOf(principal: Principal): UserPrincipal {
  if (principal.kind !== 'user') {
    throw new ForbiddenException('user principal required');
  }
  return principal;
}
