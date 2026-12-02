import { Injectable } from '@harnesys/brix';
import { bindStorageMode } from '../../domain/persistence/storage-mode.ts';
import { StorageSelection } from './storage-selection.ts';

@Injectable()
export class StorageModeBinding {
  constructor(selection: StorageSelection) {
    bindStorageMode(selection.mode);
  }
}
