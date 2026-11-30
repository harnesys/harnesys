import { z } from 'zod';
import {
  HostDownloadModeSchema,
  HostFleetConnectivitySchema,
  HostKeyEntrySchema,
  HostServiceManagerSchema,
  HostTransportSchema,
  VaultRefSchema,
} from './hosts.ts';

export const CreateHostBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).optional(),
  transport: HostTransportSchema,
  hostKeys: z.array(HostKeyEntrySchema).min(1),
});
export type CreateHostBody = z.infer<typeof CreateHostBodySchema>;

export const UpdateHostBodySchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(500).optional(),
  transport: HostTransportSchema.optional(),
  hostKeys: z.array(HostKeyEntrySchema).min(1).optional(),
  confirmChanged: z.boolean().optional(),
});
export type UpdateHostBody = z.infer<typeof UpdateHostBodySchema>;

export const ScanHostKeyBodySchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535).optional(),
});
export type ScanHostKeyBody = z.infer<typeof ScanHostKeyBodySchema>;

export const TestHostBodySchema = z.object({
  transport: HostTransportSchema,
  hostKeys: z.array(HostKeyEntrySchema).min(1),
});
export type TestHostBody = z.infer<typeof TestHostBodySchema>;

export const TrustHostKeyBodySchema = z.object({
  fingerprints: z.array(z.string().min(1)).min(1),
  confirmChanged: z.boolean().optional(),
});
export type TrustHostKeyBody = z.infer<typeof TrustHostKeyBodySchema>;

export const GenerateHostKeyBodySchema = z.object({
  name: z.string().trim().min(1).max(48),
  comment: z.string().trim().max(120).optional(),
});
export type GenerateHostKeyBody = z.infer<typeof GenerateHostKeyBodySchema>;

export const GenerateHostKeyResultSchema = z.object({
  secretRef: VaultRefSchema,
  publicKey: z.string().min(1),
});
export type GenerateHostKeyResult = z.infer<typeof GenerateHostKeyResultSchema>;

export const DeleteHostQuerySchema = z.object({
  mode: z.enum(['connection', 'full']).optional(),
});
export type DeleteHostQuery = z.infer<typeof DeleteHostQuerySchema>;

export const ProvisionHostBodySchema = z.object({
  connectivity: HostFleetConnectivitySchema.default('tunnel'),
  tunnelPort: z.number().int().min(1).max(65535).optional(),
  downloadMode: HostDownloadModeSchema.default('remote'),
  relayUrl: z
    .string()
    .trim()
    .regex(/^https?:\/\/[^\s]+$/, 'relayUrl must start with http:// or https://')
    .optional(),
  serviceManager: HostServiceManagerSchema.default('systemd-system'),
  installPrefix: z
    .string()
    .trim()
    .max(300)
    .refine((value) => value === '' || value.startsWith('/'), 'installPrefix must be absolute')
    .optional(),
  docker: z.boolean().optional(),
});
export type ProvisionHostBody = z.infer<typeof ProvisionHostBodySchema>;

export const UninstallHostBodySchema = z.object({
  removeData: z.boolean().default(false),
  deleteConnection: z.boolean().default(false),
});
export type UninstallHostBody = z.infer<typeof UninstallHostBodySchema>;

export const HostJobQuerySchema = z.object({
  since: z.coerce.number().int().nonnegative().optional(),
});
export type HostJobQuery = z.infer<typeof HostJobQuerySchema>;
