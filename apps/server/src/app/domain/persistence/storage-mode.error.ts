import { DomainException } from '@harnesys/brix';
import type { StorageMode } from './storage-mode.ts';

export class UnsupportedOnThisDeploymentException extends DomainException {
  constructor(feature: string, orgId?: string) {
    const scope = orgId === undefined ? feature : `${feature} for org ${orgId}`;
    super(
      'UNSUPPORTED_ON_THIS_DEPLOYMENT',
      `${scope} is stored in SQLite and is not available on this deployment, which runs on Postgres. Use STORAGE=sqlite for a SQLite deployment, or wait until this domain is converted to Postgres.`,
      orgId === undefined ? { feature } : { feature, orgId },
      503,
    );
  }
}

export class StorageModeReboundException extends DomainException {
  constructor(bound: StorageMode, requested: StorageMode) {
    super(
      'STORAGE_MODE_REBOUND',
      `Storage mode is already bound to ${bound} and cannot change to ${requested}; PersistenceModule binds it once at boot`,
      { bound, requested },
      500,
    );
  }
}
