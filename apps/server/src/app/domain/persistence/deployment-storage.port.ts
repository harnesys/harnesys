import type { StorageMode } from './storage-mode.ts';

export abstract class DeploymentStoragePort {
  abstract mode(): StorageMode;
  abstract sqliteAvailable(): boolean;
}
