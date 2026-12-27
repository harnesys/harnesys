import { DRIVERS } from '@harnesys/studio-shared';
import { z } from 'zod';

const driver = z.enum(DRIVERS);
const optionalText = z.string().trim().nullish();
const patchText = z.string().nullable();
const concurrency = z.number().int().positive();
const rateLimitBucket = z.number().int().positive();
const providerHeaders = z.record(z.string().min(1), z.string());
const modelRateLimits = z
  .object({
    rpm: rateLimitBucket.optional(),
    rpd: rateLimitBucket.optional(),
    tpm: rateLimitBucket.optional(),
    tpd: rateLimitBucket.optional(),
  })
  .passthrough();
const modelMetadata = z
  .object({
    rateLimits: modelRateLimits.optional(),
    maxConcurrent: concurrency.optional(),
  })
  .passthrough();
export const createProviderBody = z.object({
  name: z.string().trim().min(1),
  driver,
  apiUrl: optionalText,
  apiKey: optionalText,
  apiKeySecretName: optionalText,
  headers: providerHeaders.optional(),
  enabled: z.boolean().optional(),
  maxConcurrent: concurrency.nullish(),
  rateLimits: modelRateLimits.nullish(),
});
export const updateProviderBody = z.object({
  name: z.string().trim().min(1).optional(),
  driver: driver.optional(),
  enabled: z.boolean().optional(),
  apiUrl: patchText.optional(),
  apiKey: patchText.optional(),
  apiKeySecretName: patchText.optional(),
  headers: providerHeaders.optional(),
  maxConcurrent: concurrency.nullable().optional(),
  rateLimits: modelRateLimits.nullable().optional(),
});
const exportModelBody = z.object({
  name: z.string().trim().min(1),
  kind: z.string().trim().min(1).default('chat'),
  metadata: modelMetadata.optional(),
});
export const importProvidersBody = z.object({
  version: z.literal(1),
  exportedAt: z.string().optional(),
  providers: z.array(
    z.object({
      name: z.string().trim().min(1),
      driver,
      apiUrl: z.string().trim().optional(),
      apiKey: z.string().trim().optional(),
      headers: z.record(z.string(), z.string()).optional(),
      enabled: z.boolean().default(true),
      maxConcurrent: concurrency.nullish(),
      rateLimits: modelRateLimits.nullish(),
      models: z.array(exportModelBody).default([]),
    }),
  ),
});

export const createProviderModelBody = z.object({
  name: z.string().trim().min(1),
  kind: z.string().trim().min(1).optional(),
  metadata: modelMetadata.optional(),
});
export const updateProviderModelBody = z.object({
  name: z.string().trim().min(1).optional(),
  kind: z.string().trim().min(1).optional(),
  metadata: modelMetadata.optional(),
});
export const ollamaInfoBody = z.object({
  name: z.string().trim().min(1),
});
