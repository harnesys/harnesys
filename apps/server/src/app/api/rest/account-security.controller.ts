import { Body, type BrixContext, Controller, Ctx, HttpCode, Post, Public } from '@harnesys/brix';
import { isTwoFactorChallenge } from '../../application/identity/login.use-case.ts';
import {
  ClearScreenLockUseCase,
  SetScreenLockUseCase,
  VerifyScreenLockUseCase,
} from '../../application/identity/screen-lock.use-cases.ts';
import type { SessionTokens } from '../../application/identity/session-tokens.ts';
import {
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  SetupTwoFactorUseCase,
  type TwoFactorConfirmResult,
  type TwoFactorSetupResult,
  VerifyTwoFactorLoginUseCase,
} from '../../application/identity/two-factor.use-cases.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import {
  type ScreenLockClearBody,
  ScreenLockClearSchema,
  type ScreenLockSetBody,
  ScreenLockSetSchema,
  type ScreenLockVerifyBody,
  ScreenLockVerifySchema,
  type TwoFactorCodeBody,
  TwoFactorCodeSchema,
  type TwoFactorDisableBody,
  TwoFactorDisableSchema,
  type TwoFactorPasswordBody,
  TwoFactorPasswordSchema,
  type TwoFactorVerifyBody,
  TwoFactorVerifySchema,
} from './session.schema.ts';
import {
  type SessionAccessTokens,
  setRefreshCookie,
  setWebSessionCookies,
  toAccessTokens,
  toWebAccessTokens,
  type WebSessionAccessTokens,
} from './web-session-auth.ts';

@Controller('session')
export class AccountSecurityController {
  constructor(
    private readonly setupTwoFactor: SetupTwoFactorUseCase,
    private readonly confirmTwoFactor: ConfirmTwoFactorUseCase,
    private readonly disableTwoFactor: DisableTwoFactorUseCase,
    private readonly verifyTwoFactor: VerifyTwoFactorLoginUseCase,
    private readonly setScreenLock: SetScreenLockUseCase,
    private readonly clearScreenLock: ClearScreenLockUseCase,
    private readonly verifyScreenLock: VerifyScreenLockUseCase,
  ) {}

  @Post('2fa/setup')
  @HttpCode(200)
  async setup(
    @SessionPrincipal() principal: Principal,
    @Body(TwoFactorPasswordSchema) body: TwoFactorPasswordBody,
  ): Promise<TwoFactorSetupResult> {
    return await this.setupTwoFactor.execute({ principal, password: body.password });
  }

  @Post('2fa/confirm')
  @HttpCode(200)
  async confirm(
    @SessionPrincipal() principal: Principal,
    @Body(TwoFactorCodeSchema) body: TwoFactorCodeBody,
  ): Promise<TwoFactorConfirmResult> {
    return await this.confirmTwoFactor.execute({ principal, code: body.code });
  }

  @Post('2fa/disable')
  @HttpCode(204)
  async disable(
    @SessionPrincipal() principal: Principal,
    @Body(TwoFactorDisableSchema) body: TwoFactorDisableBody,
  ): Promise<void> {
    await this.disableTwoFactor.execute({
      principal,
      password: body.password,
      code: body.code,
    });
  }

  @Public()
  @Post('2fa/verify')
  @HttpCode(200)
  async verify(
    @Body(TwoFactorVerifySchema) body: TwoFactorVerifyBody,
    @Ctx() ctx: BrixContext,
  ): Promise<SessionAccessTokens> {
    const tokens = await this.verifiedSession(body);
    setRefreshCookie(ctx, tokens.refreshToken, tokens.refreshExpiresAt);
    return toAccessTokens(tokens);
  }

  @Public()
  @Post('web/2fa/verify')
  @HttpCode(200)
  async webVerify(
    @Body(TwoFactorVerifySchema) body: TwoFactorVerifyBody,
    @Ctx() ctx: BrixContext,
  ): Promise<WebSessionAccessTokens> {
    const tokens = await this.verifiedSession(body);
    setWebSessionCookies(ctx, tokens.refreshToken, tokens.refreshExpiresAt);
    return toWebAccessTokens(tokens);
  }

  @Post('screen-lock')
  @HttpCode(200)
  async lock(
    @SessionPrincipal() principal: Principal,
    @Body(ScreenLockSetSchema) body: ScreenLockSetBody,
  ): Promise<{ screenLockTimeoutSec: number }> {
    return await this.setScreenLock.execute({
      principal,
      password: body.password,
      pin: body.pin,
      timeoutSec: body.timeoutSec,
    });
  }

  @Post('screen-lock/clear')
  @HttpCode(200)
  async unlockConfig(
    @SessionPrincipal() principal: Principal,
    @Body(ScreenLockClearSchema) body: ScreenLockClearBody,
  ): Promise<{ screenLockTimeoutSec: null }> {
    return await this.clearScreenLock.execute({ principal, password: body.password });
  }

  @Post('screen-lock/verify')
  @HttpCode(204)
  async unlock(
    @SessionPrincipal() principal: Principal,
    @Body(ScreenLockVerifySchema) body: ScreenLockVerifyBody,
  ): Promise<void> {
    await this.verifyScreenLock.execute({ principal, pin: body.pin });
  }

  private async verifiedSession(body: TwoFactorVerifyBody): Promise<SessionTokens> {
    const outcome = await this.verifyTwoFactor.execute({
      challengeToken: body.challengeToken,
      code: body.code,
    });
    if (isTwoFactorChallenge(outcome)) {
      throw new Error('two-factor verification cannot require another challenge');
    }
    return outcome;
  }
}
