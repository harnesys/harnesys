import { Configuration, Injectable } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import type { StorageMode } from '../../domain/persistence/storage-mode.ts';

@Injectable()
export class StorageSelection {
  readonly mode: StorageMode;

  constructor(@Configuration() config: AppConfig) {
    this.mode = config.storage?.mode ?? 'sqlite';
  }

  select<T>(sqlite: T, postgres: T): T {
    return this.mode === 'postgres' ? postgres : sqlite;
  }
}
