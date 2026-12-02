import {
  StorageModeReboundException,
  UnsupportedOnThisDeploymentException,
} from './storage-mode.error.ts';

export type StorageMode = 'sqlite' | 'postgres';

export const DEFAULT_STORAGE_MODE: StorageMode = 'sqlite';

let boundMode: StorageMode | undefined;

export function bindStorageMode(mode: StorageMode): void {
  if (boundMode === mode) {
    return;
  }
  if (boundMode !== undefined) {
    throw new StorageModeReboundException(boundMode, mode);
  }
  boundMode = mode;
}

export function unbindStorageMode(): void {
  boundMode = undefined;
}

export function currentStorageMode(): StorageMode {
  return boundMode ?? DEFAULT_STORAGE_MODE;
}

export function assertSqliteStorage(feature: string, orgId?: string): void {
  if (currentStorageMode() === 'postgres') {
    throw new UnsupportedOnThisDeploymentException(feature, orgId);
  }
}
