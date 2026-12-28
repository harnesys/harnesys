import { HealthCheck, type HealthCheckResult, Injectable } from '@harnesys/brix';
import { sql } from 'kysely';
import { IdentityPersistenceProvider } from './persistence-provider.ts';

export const STORAGE_HEALTH_TIMEOUT_MS = 2_000;

export async function probeStorageHealth(
  identity: IdentityPersistenceProvider,
  timeoutMs: number = STORAGE_HEALTH_TIMEOUT_MS,
): Promise<HealthCheckResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const probe = (async (): Promise<HealthCheckResult> => {
    const session = await identity.openIdentity();
    await sql`SELECT 1`.execute(session.kysely);
    return { status: 'up' };
  })().catch(
    (error): HealthCheckResult => ({
      status: 'down',
      message: error instanceof Error ? error.message : String(error),
    }),
  );

  const timeout = new Promise<HealthCheckResult>((resolve) => {
    timer = setTimeout(() => {
      resolve({
        status: 'down',
        message: `storage health check timed out after ${timeoutMs}ms`,
      });
    }, timeoutMs);
  });

  try {
    return await Promise.race([probe, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

@Injectable()
export class StorageHealthCheck extends HealthCheck {
  readonly name = 'storage';

  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  override check(): Promise<HealthCheckResult> {
    return probeStorageHealth(this.identity, STORAGE_HEALTH_TIMEOUT_MS);
  }
}
