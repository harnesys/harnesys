import { Injectable, type ModuleDestroyHook } from '@harnesys/brix';
import {
  bindStorageMode,
  currentStorageMode,
  type StorageMode,
  unbindStorageMode,
} from '../../domain/persistence/storage-mode.ts';
import { StorageSelection } from './storage-selection.ts';

@Injectable()
export class StorageModeBinding implements ModuleDestroyHook {
  private readonly mode: StorageMode;

  constructor(selection: StorageSelection) {
    this.mode = selection.mode;
    bindStorageMode(this.mode);
  }

  onModuleDestroy(): void {
    if (currentStorageMode() === this.mode) {
      unbindStorageMode();
    }
  }
}
