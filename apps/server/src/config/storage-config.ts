import { DomainException } from '@harnesys/brix';
import { z } from 'zod';
import type { StorageMode } from '../app/domain/persistence/storage-mode.ts';

const EmptyableString = z.preprocess((value) => value ?? '', z.string());

export type { StorageMode };

export interface StorageConfigInput {
  readonly mode: string;
  readonly databaseUrl: string;
}

export interface ResolvedStorageConfig {
  readonly mode: StorageMode;
  readonly databaseUrl: string;
}

export class StorageConfigurationException extends DomainException {
  constructor(message: string) {
    super('STORAGE_CONFIGURATION_INVALID', message, undefined, 500);
  }
}

export function resolveStorageConfig(input: StorageConfigInput): ResolvedStorageConfig {
  const mode = input.mode.trim().toLowerCase();
  const databaseUrl = input.databaseUrl.trim();

  if (mode === 'sqlite') {
    return { mode: 'sqlite', databaseUrl: '' };
  }
  if (mode === 'postgres') {
    if (databaseUrl === '') {
      throw new StorageConfigurationException(
        'STORAGE=postgres requires DATABASE_URL; set DATABASE_URL or STORAGE=sqlite',
      );
    }
    return { mode: 'postgres', databaseUrl };
  }
  if (mode !== '') {
    throw new StorageConfigurationException(
      `Unknown STORAGE value "${mode}"; use postgres, sqlite, or leave it empty`,
    );
  }
  if (databaseUrl === '') {
    return { mode: 'sqlite', databaseUrl: '' };
  }
  return { mode: 'postgres', databaseUrl };
}

export const StorageConfigSchema = z
  .preprocess(
    (value) => value ?? {},
    z.object({
      mode: EmptyableString.default(''),
      databaseUrl: EmptyableString.default(''),
    }),
  )
  .transform((input) => resolveStorageConfig(input))
  .prefault({ mode: '', databaseUrl: '' });
