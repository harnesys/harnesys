import { Configuration, Injectable } from '@harnesys/brix';
import type { StorageMode } from '../../../config/storage-config.ts';
import type { AppConfig } from '../../../config.schema.ts';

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
