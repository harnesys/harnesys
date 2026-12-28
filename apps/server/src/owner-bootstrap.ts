import type { Logger } from '@harnesys/brix';
import type { InitOwnerUseCase } from './app/application/identity/init-owner.use-case.ts';
import { OwnerAlreadyInitializedException } from './app/domain/identity/identity.error.ts';
import type { UserRepository } from './app/domain/identity/user-repository.port.ts';

export interface OwnerBootstrapInput {
  readonly webEnabled: boolean;
  readonly ownerPassword: string | undefined;
  readonly ownerLogin: string;
  readonly ownerName: string;
  readonly initOwner: Pick<InitOwnerUseCase, 'execute'>;
  readonly users: Pick<UserRepository, 'count'>;
  readonly logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

export async function runOwnerBootstrap(input: OwnerBootstrapInput): Promise<boolean> {
  if (input.ownerPassword) {
    try {
      const result = await input.initOwner.execute({
        login: input.ownerLogin,
        name: input.ownerName,
        password: input.ownerPassword,
      });
      input.logger.info({ userId: result.userId }, 'owner created from env');
    } catch (error) {
      if (error instanceof OwnerAlreadyInitializedException) {
        input.logger.info({}, 'users already exist, OWNER_PASSWORD ignored');
      } else {
        input.logger.warn({ error }, 'owner bootstrap failed');
      }
    }
    return true;
  }

  if (!input.webEnabled) {
    const existingUsers = await input.users.count();
    if (existingUsers === 0) {
      input.logger.error(
        {},
        'OWNER_PASSWORD is required on first boot when HARNESYS_WEB_ENABLED=false and no users exist yet',
      );
      return false;
    }
  }

  return true;
}
