import { ServerBindingSchema } from '@harnesys/brix';
import {
  DEFAULT_PREVIEW_SUBDOMAIN_PREFIX,
  normalizePreviewSubdomainPrefix,
} from '@harnesys/contracts';
import { z } from 'zod';
import type { ResolvedStorageConfig } from './config/storage-config.ts';
import { StorageConfigSchema } from './config/storage-config.ts';

const EmptyableString = z.preprocess((value) => value ?? '', z.string());

export const PushConfigSchema = z.object({
  subject: EmptyableString.default(''),
  publicKey: EmptyableString.default(''),
  privateKey: EmptyableString.default(''),
});
export type PushConfig = z.infer<typeof PushConfigSchema>;

export const HarnesysPathsConfigSchema = z.object({
  home: EmptyableString.default(''),
  masterKey: EmptyableString.default(''),
  publicUrl: EmptyableString.default(''),
  previewSubdomainPrefix: z
    .string()
    .default(DEFAULT_PREVIEW_SUBDOMAIN_PREFIX)
    .transform(normalizePreviewSubdomainPrefix),
  push: PushConfigSchema.optional(),
});
export type HarnesysPathsConfig = z.infer<typeof HarnesysPathsConfigSchema>;

export const GithubAppConfigSchema = z.object({
  appId: EmptyableString.default(''),
  privateKey: EmptyableString.default('').transform(normalizePem),
  clientId: EmptyableString.default(''),
  clientSecret: EmptyableString.default(''),
  webhookSecret: EmptyableString.default(''),
  appSlug: EmptyableString.default(''),
});

function normalizePem(value: string): string {
  return value.replace(/\\n/g, '\n').trim();
}
export type GithubAppConfig = z.infer<typeof GithubAppConfigSchema>;

const AppSectionSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  version: z.string(),
});

export const AppConfigSchema = z.object({
  environment: z.string().default('local'),
  server: ServerBindingSchema,
  app: AppSectionSchema,
  harnesys: HarnesysPathsConfigSchema.default({
    home: '',
    masterKey: '',
    publicUrl: '',
    previewSubdomainPrefix: DEFAULT_PREVIEW_SUBDOMAIN_PREFIX,
  }),
  githubApp: GithubAppConfigSchema.default({
    appId: '',
    privateKey: '',
    clientId: '',
    clientSecret: '',
    webhookSecret: '',
    appSlug: '',
  }),
  storage: StorageConfigSchema,
});

type ParsedAppConfig = z.infer<typeof AppConfigSchema>;

export type AppConfig = Omit<ParsedAppConfig, 'storage'> & {
  storage?: ResolvedStorageConfig;
};
