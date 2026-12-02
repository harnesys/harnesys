import { Injectable } from '@harnesys/brix';
import { DeploymentStoragePort } from '../../domain/persistence/deployment-storage.port.ts';
import { currentStorageMode, type StorageMode } from '../../domain/persistence/storage-mode.ts';

@Injectable()
export class DeploymentStorageAdapter extends DeploymentStoragePort {
  mode(): StorageMode {
    return currentStorageMode();
  }

  sqliteAvailable(): boolean {
    return currentStorageMode() === 'sqlite';
  }
}
