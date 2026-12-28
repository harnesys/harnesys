import type { Logger } from '@harnesys/brix';
import type { InitOwnerUseCase } from './app/application/identity/init-owner.use-case.ts';
import { OwnerAlreadyInitializedException } from './app/domain/identity/identity.error.ts';
import type { UserRepository } from './app/domain/identity/user-repository.port.ts';

export const OWNER_PASSWORD_MIN_LENGTH_PRODUCTION = 12;

const DISALLOWED_OWNER_PASSWORDS: ReadonlySet<string> = new Set([
  'change-me',
  'changeme',
  'change-me-please',
  'change_me',
  'password',
  'password123',
  'password1234',
  'admin',
  'admin123',
  'admin1234',
  'admin12345678',
  'owner',
  'root',
  'secret',
  'default',
  'harnesys',
  'harnesys-local',
  '123456789012',
  'qwerty123456',
  'letmein12345',
]);

export function validateProductionOwnerPassword(password: string): string | null {
  if (password.length < OWNER_PASSWORD_MIN_LENGTH_PRODUCTION) {
    return `OWNER_PASSWORD must be at least ${OWNER_PASSWORD_MIN_LENGTH_PRODUCTION} characters in production`;
  }
  const normalized = password.trim().toLowerCase();
  if (DISALLOWED_OWNER_PASSWORDS.has(normalized)) {
    return 'OWNER_PASSWORD must not use a default or placeholder value in production';
  }
  return null;
}

export interface OwnerBootstrapInput {
  readonly webEnabled: boolean;
  readonly ownerPassword: string | undefined;
  readonly ownerLogin: string;
  readonly ownerName: string;
  readonly isProduction?: boolean;
  readonly initOwner: Pick<InitOwnerUseCase, 'execute'>;
  readonly users: Pick<UserRepository, 'count'>;
  readonly logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

async function bootstrapFromOwnerPassword(
  input: OwnerBootstrapInput,
  ownerPassword: string,
): Promise<boolean> {
  const existingUsers = await input.users.count();
  if (existingUsers > 0) {
    input.logger.info({}, 'users already exist, OWNER_PASSWORD ignored');
    return true;
  }
  if (input.isProduction) {
    const validationError = validateProductionOwnerPassword(ownerPassword);
    if (validationError !== null) {
      input.logger.error({}, validationError);
      return false;
    }
  }
  try {
    const result = await input.initOwner.execute({
      login: input.ownerLogin,
      name: input.ownerName,
      password: ownerPassword,
    });
    input.logger.info({ userId: result.userId }, 'owner created from env');
    return true;
  } catch (error) {
    if (error instanceof OwnerAlreadyInitializedException) {
      input.logger.info({}, 'users already exist, OWNER_PASSWORD ignored');
      return true;
    }
    input.logger.error({ error }, 'owner bootstrap failed');
    return false;
  }
}

export async function runOwnerBootstrap(input: OwnerBootstrapInput): Promise<boolean> {
  if (input.ownerPassword) {
    return await bootstrapFromOwnerPassword(input, input.ownerPassword);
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
