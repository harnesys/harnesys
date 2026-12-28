import {
  Body,
  type BrixContext,
  Controller,
  Ctx,
  ForbiddenException,
  HttpCode,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@harnesys/brix';
import {
  type PairBody,
  PairBodySchema,
  type PairResponse,
  type PromoteAcceptBody,
  PromoteAcceptBodySchema,
  type PromoteAcceptResponse,
  type RetargetBody,
  RetargetBodySchema,
} from '@harnesys/contracts';
import { getConnInfo } from 'hono/bun';
import {
  PAIR_TOKEN_HEADER,
  PairBootstrapTokenService,
} from '../../application/fleet/pair-bootstrap-token.service.ts';
import { PairWithRelayUseCase } from '../../application/fleet/pair-with-relay.use-case.ts';
import { RetargetUseCase } from '../../application/fleet/retarget.use-case.ts';
import { PromoteRelayUseCase } from '../../application/host/promote-relay.use-case.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { HostAdminGuard } from '../guards/host-admin.guard.ts';
import { sessionPrincipalOf } from '../guards/session.guard.ts';

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function isLoopbackPeer(ctx: BrixContext): boolean {
  try {
    const address = getConnInfo(ctx).remote.address;
    return typeof address === 'string' && LOOPBACK_ADDRESSES.has(address);
  } catch {
    return false;
  }
}

@Controller('discovery')
export class DiscoveryController {
  constructor(
    private readonly pairWithRelay: PairWithRelayUseCase,
    private readonly retarget: RetargetUseCase,
    private readonly promote: PromoteRelayUseCase,
    private readonly users: UserRepository,
    private readonly orgs: OrgMachineStore,
    private readonly pairTokens: PairBootstrapTokenService,
  ) {}

  @Post('pair')
  @HttpCode(201)
  async pair(@Body(PairBodySchema) body: PairBody, @Ctx() ctx: BrixContext): Promise<PairResponse> {
    const principal = sessionPrincipalOf(ctx);
    if (principal !== null) {
      if (principal.kind !== 'user' || principal.isHostAdmin !== true) {
        throw new ForbiddenException('Host admin role required');
      }
      const result = await this.pairWithRelay.execute(body);
      this.pairTokens.clear();
      return result;
    }
    await this.assertFirstBootPairAllowed(ctx);
    const result = await this.pairWithRelay.execute(body);
    this.pairTokens.clear();
    return result;
  }

  @UseGuards(HostAdminGuard)
  @Post('retarget')
  retargetOrg(@Body(RetargetBodySchema) body: RetargetBody): { ok: true; relayUrl: string } {
    return this.retarget.execute(body);
  }

  @UseGuards(HostAdminGuard)
  @Post('promote/accept')
  acceptPromote(
    @Body(PromoteAcceptBodySchema) body: PromoteAcceptBody,
  ): Promise<PromoteAcceptResponse> {
    return this.promote.accept(body);
  }

  private async assertFirstBootPairAllowed(ctx: BrixContext): Promise<void> {
    const emptyHost = (await this.users.count()) === 0 && this.orgs.list().length === 0;
    if (!emptyHost) {
      throw new ForbiddenException('Unauthenticated pair is only allowed on an uninitialized host');
    }
    if (!isLoopbackPeer(ctx)) {
      throw new ForbiddenException('Unauthenticated pair is loopback-only');
    }
    if (ctx.req.header('x-forwarded-for') || ctx.req.header('forwarded')) {
      throw new ForbiddenException('Forwarded headers are not allowed for unauthenticated pair');
    }
    const token = ctx.req.header(PAIR_TOKEN_HEADER);
    if (!this.pairTokens.verify(token)) {
      throw new UnauthorizedException('Invalid or missing host pair token');
    }
  }
}
