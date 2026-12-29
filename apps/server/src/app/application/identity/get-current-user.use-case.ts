import { ForbiddenException, Injectable, UnauthorizedException } from '@harnesys/brix';
import type { EntityColorOrHex } from '@harnesys/contracts';
import { type Principal } from '../../domain/identity/principal.ts';
import { type AccountRole, roleFromCapabilities } from '../../domain/identity/role-presets.ts';
import { type UserRecord, UserRepository } from '../../domain/identity/user-repository.port.ts';
import { UserSecurityStore } from '../../domain/identity/user-security.port.ts';

export interface CurrentUserView {
  userId: string;
  login: string;
  name: string;
  avatar: string | null;
  color: EntityColorOrHex | null;
  role: AccountRole;
  capabilities: string[];
  twoFactorEnabled: boolean;
  screenLockTimeoutSec: number | null;
}

export interface GetCurrentUserInput {
  principal: Principal;
}

export function currentUserViewOf(
  user: UserRecord,
  capabilities: string[],
  security: { twoFactorEnabled: boolean; screenLockTimeoutSec: number | null } = {
    twoFactorEnabled: false,
    screenLockTimeoutSec: null,
  },
): CurrentUserView {
  return {
    userId: user.id,
    login: user.login,
    name: user.name,
    avatar: user.avatar,
    color: user.color,
    role: roleFromCapabilities(capabilities),
    capabilities: [...capabilities],
    twoFactorEnabled: security.twoFactorEnabled,
    screenLockTimeoutSec: security.screenLockTimeoutSec,
  };
}

@Injectable()
export class GetCurrentUserUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly security: UserSecurityStore,
  ) {}

  async execute(input: GetCurrentUserInput): Promise<CurrentUserView> {
    if (input.principal.kind !== 'user') {
      throw new ForbiddenException('A user session is required');
    }
    const user = await this.users.findById(input.principal.userId);
    if (!user) {
      throw new UnauthorizedException('The session user no longer exists');
    }
    const security = await this.security.get(user.id);
    return currentUserViewOf(user, input.principal.capabilities, {
      twoFactorEnabled: security.totpEnabled,
      screenLockTimeoutSec: security.lockPinHash ? security.lockTimeoutSec : null,
    });
  }
}
