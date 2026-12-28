import {
  isLoopbackHost,
  normalizeOrigin,
  parseCorsOriginsList,
  type ServerBinding,
  ServerBindingSchema,
  type ServerCorsBinding,
} from '@harnesys/brix';
import {
  DEFAULT_PREVIEW_SUBDOMAIN_PREFIX,
  normalizePreviewSubdomainPrefix,
} from '@harnesys/contracts';
import { z } from 'zod';
import { isValidTrustedProxiesConfig } from './app/api/rest/trusted-proxy.ts';
import type { ResolvedStorageConfig } from './config/storage-config.ts';
import { StorageConfigSchema } from './config/storage-config.ts';

const EmptyableString = z.preprocess((value) => value ?? '', z.string());

function isValidMasterKey(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') {
    return true;
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    return false;
  }
  const bytes = Buffer.from(trimmed, 'base64');
  if (bytes.length !== 32) {
    return false;
  }
  return bytes.toString('base64').replace(/=+$/, '') === trimmed.replace(/=+$/, '');
}

export const PushConfigSchema = z.object({
  subject: EmptyableString.default(''),
  publicKey: EmptyableString.default(''),
  privateKey: EmptyableString.default(''),
});
export type PushConfig = z.infer<typeof PushConfigSchema>;

export const HarnesysPathsConfigSchema = z.object({
  home: EmptyableString.default(''),
  masterKey: EmptyableString.default('').refine(isValidMasterKey, {
    message: 'Invalid master key length: expected base64-encoded 32 bytes',
  }),
  publicUrl: EmptyableString.default(''),
  corsOrigins: EmptyableString.optional(),
  trustedProxies: EmptyableString.refine(isValidTrustedProxiesConfig, {
    message:
      'Invalid HARNESYS_TRUSTED_PROXIES entry: expected comma-separated IP addresses or CIDRs',
  }).optional(),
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

const DESKTOP_BUNDLED_ASSETS_ENV = 'HARNESYS_BUNDLED_ASSETS';

export function resolveAppCorsBinding(args: {
  existing?: ServerCorsBinding;
  publicUrl: string;
  corsOrigins?: string;
  host: string;
  environment: string;
  isDesktop: boolean;
}): ServerCorsBinding {
  const candidates: string[] = [...(args.existing?.allowedOrigins ?? [])];
  const publicOrigin = normalizeOrigin(args.publicUrl);
  if (publicOrigin !== null) {
    candidates.push(publicOrigin);
  }
  candidates.push(...parseCorsOriginsList(args.corsOrigins));

  return {
    allowedOrigins: parseCorsOriginsList(candidates),
    allowTauriOrigins:
      args.existing?.allowTauriOrigins ?? (isLoopbackHost(args.host) || args.isDesktop),
    allowLocalDevOrigins:
      args.existing?.allowLocalDevOrigins ?? args.environment.trim().toLowerCase() !== 'production',
    maxAge: args.existing?.maxAge ?? 600,
  };
}

export const AppConfigSchema = z
  .object({
    environment: z.string().default('local'),
    server: ServerBindingSchema,
    app: AppSectionSchema,
    harnesys: HarnesysPathsConfigSchema.default({
      home: '',
      masterKey: '',
      publicUrl: '',
      corsOrigins: '',
      trustedProxies: '',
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
  })
  .transform((parsed) => ({
    ...parsed,
    server: {
      ...parsed.server,
      cors: resolveAppCorsBinding({
        existing: parsed.server.cors,
        publicUrl: parsed.harnesys.publicUrl,
        corsOrigins: parsed.harnesys.corsOrigins,
        host: parsed.server.host,
        environment: parsed.environment,
        isDesktop: (process.env[DESKTOP_BUNDLED_ASSETS_ENV] ?? '').trim() !== '',
      }),
    },
  }));

type ParsedAppConfig = z.infer<typeof AppConfigSchema>;

export type AppConfig = Omit<ParsedAppConfig, 'storage' | 'server'> & {
  server: ServerBinding;
  storage?: ResolvedStorageConfig;
};
