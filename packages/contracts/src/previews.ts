import { z } from 'zod';

export const DEFAULT_PREVIEW_SUBDOMAIN_PREFIX = 'preview';
const PREVIEW_SUBDOMAIN_PREFIX_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function normalizePreviewSubdomainPrefix(raw: string | undefined): string {
  const value = (raw ?? DEFAULT_PREVIEW_SUBDOMAIN_PREFIX).trim().toLowerCase();
  if (value === '') {
    return '';
  }
  if (!PREVIEW_SUBDOMAIN_PREFIX_PATTERN.test(value)) {
    throw new Error(
      'PREVIEW_SUBDOMAIN_PREFIX must be a single DNS label (a-z, 0-9, hyphen) or empty',
    );
  }
  return value;
}

export const PREVIEW_PORT_MIN = 1;
export const PREVIEW_PORT_MAX = 65535;

export const PreviewSessionKindSchema = z.enum(['static', 'proxy', 'external']);
export type PreviewSessionKind = z.infer<typeof PreviewSessionKindSchema>;

export const PreviewSessionViewSchema = z.object({
  id: z.string().min(1),
  kind: PreviewSessionKindSchema,
  name: z.string(),
  url: z.string().min(1),
  externalUrl: z.string().nullable(),
  sourceId: z.string().min(1).nullable(),
  path: z.string().nullable(),
  worktreeId: z.string().min(1).nullable(),
  port: z.number().int().min(PREVIEW_PORT_MIN).max(PREVIEW_PORT_MAX).nullable(),
  createdAt: z.string().min(1),
  expiresAt: z.string().min(1),
});
export type PreviewSessionView = z.infer<typeof PreviewSessionViewSchema>;

export const CreateStaticPreviewBodySchema = z.object({
  sourceId: z.string().trim().min(1),
  path: z.string(),
  worktreeId: z.string().trim().min(1).optional(),
});
export type CreateStaticPreviewBody = z.infer<typeof CreateStaticPreviewBodySchema>;

export const CreateProxyPreviewBodySchema = z.object({
  port: z.number().int().min(PREVIEW_PORT_MIN).max(PREVIEW_PORT_MAX),
});
export type CreateProxyPreviewBody = z.infer<typeof CreateProxyPreviewBodySchema>;

export const CreateExternalPreviewBodySchema = z.object({
  url: z.string().trim().min(1),
});
export type CreateExternalPreviewBody = z.infer<typeof CreateExternalPreviewBodySchema>;

export const ListPreviewsResponseSchema = z.object({
  sessions: z.array(PreviewSessionViewSchema),
});
export type ListPreviewsResponse = z.infer<typeof ListPreviewsResponseSchema>;

export const PreviewListeningPortSchema = z.object({
  port: z.number().int().min(PREVIEW_PORT_MIN).max(PREVIEW_PORT_MAX),
  pid: z.number().int().positive().nullable(),
  command: z.string().nullable(),
});
export type PreviewListeningPort = z.infer<typeof PreviewListeningPortSchema>;

export const ListPreviewPortsResponseSchema = z.object({
  ports: z.array(PreviewListeningPortSchema),
});
export type ListPreviewPortsResponse = z.infer<typeof ListPreviewPortsResponseSchema>;

export const DeletePreviewResponseSchema = z.object({
  ok: z.literal(true),
});
export type DeletePreviewResponse = z.infer<typeof DeletePreviewResponseSchema>;
