import { ValidationException } from '@harnesys/brix';
import { FEED_ATTACHMENT_MAX_BYTES } from '@harnesys/contracts';
import { FEED_ATTACHMENTS_MAX } from 'harnesys';
import { z } from 'zod';
import type { WorkflowArtifactService } from '../../../application/workflows/runs/workflow-artifact.service.ts';
import { WorkflowArtifactNotFoundException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowArtifactRecord } from '../../../domain/workflow/run/workflow-run.ts';

type WorkflowArtifactReader = Pick<WorkflowArtifactService, 'readContent'>;

const FEED_ATTACHMENT_NAME_MAX = 255;
const FEED_ATTACHMENT_MEDIA_TYPE_MAX = 200;
const STRICT_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const AttachmentNameSchema = z
  .string()
  .trim()
  .min(1, `name must be a non-empty string of 1..${FEED_ATTACHMENT_NAME_MAX} characters`)
  .max(FEED_ATTACHMENT_NAME_MAX, `name must be at most ${FEED_ATTACHMENT_NAME_MAX} characters`);

const AttachmentMediaTypeSchema = z
  .string()
  .trim()
  .min(1, `mediaType must be a non-empty string of 1..${FEED_ATTACHMENT_MEDIA_TYPE_MAX} characters`)
  .max(
    FEED_ATTACHMENT_MEDIA_TYPE_MAX,
    `mediaType must be at most ${FEED_ATTACHMENT_MEDIA_TYPE_MAX} characters`,
  );

const RawAttachmentSchema = z
  .object({
    name: AttachmentNameSchema.optional(),
    mediaType: AttachmentMediaTypeSchema.optional(),
    dataBase64: z.string().min(1, 'dataBase64 must be a non-empty base64 string').optional(),
    artifactId: z
      .string()
      .trim()
      .min(1, 'artifactId must be a non-empty workflow artifact id')
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasData = value.dataBase64 !== undefined;
    const hasArtifact = value.artifactId !== undefined;
    if (hasData && hasArtifact) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message:
          'must set either dataBase64 (inline binary) or artifactId (workflow artifact), not both',
      });
      return;
    }
    if (!hasData && !hasArtifact) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message:
          'must set either dataBase64 (inline base64 file) or artifactId (workflow artifact id)',
      });
      return;
    }
    if (hasData && value.name === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['name'],
        message: 'name is required for inline dataBase64 attachments',
      });
    }
  });

export type RawFeedAttachment = z.infer<typeof RawAttachmentSchema>;

export const FeedAttachmentsInputSchema = z
  .array(RawAttachmentSchema)
  .max(FEED_ATTACHMENTS_MAX, `attachments allows at most ${FEED_ATTACHMENTS_MAX} attachments`)
  .default([]);

export interface ParsedInlineAttachment {
  kind: 'inline';
  name: string;
  mediaType?: string;
  dataBase64: string;
}

export interface ParsedArtifactAttachment {
  kind: 'artifact';
  artifactId: string;
  name?: string;
  mediaType?: string;
}

export type ParsedFeedAttachment = ParsedInlineAttachment | ParsedArtifactAttachment;

export interface PreparedFeedAttachment {
  name: string;
  mediaType: string;
  bytes: Uint8Array;
}

function normalizeAttachment(item: RawFeedAttachment): ParsedFeedAttachment {
  if (item.dataBase64 !== undefined) {
    if (item.name === undefined) {
      throw new ValidationException('attachments: inline dataBase64 attachment is missing a name');
    }
    return {
      kind: 'inline',
      name: item.name,
      ...(item.mediaType !== undefined ? { mediaType: item.mediaType } : {}),
      dataBase64: item.dataBase64,
    };
  }
  if (item.artifactId !== undefined) {
    return {
      kind: 'artifact',
      artifactId: item.artifactId,
      ...(item.name !== undefined ? { name: item.name } : {}),
      ...(item.mediaType !== undefined ? { mediaType: item.mediaType } : {}),
    };
  }
  throw new ValidationException('attachments: invalid attachment shape');
}

export function toParsedAttachments(items: readonly RawFeedAttachment[]): ParsedFeedAttachment[] {
  return items.map(normalizeAttachment);
}

function base64Padding(value: string): number {
  if (value.endsWith('==')) {
    return 2;
  }
  if (value.endsWith('=')) {
    return 1;
  }
  return 0;
}

function decodeAttachmentBase64(path: string, value: string): Uint8Array {
  if (value.length === 0 || value.length % 4 !== 0 || !STRICT_BASE64.test(value)) {
    throw new ValidationException(
      `${path}: must be strict base64 (standard alphabet, padded, no whitespace)`,
    );
  }
  const byteLength = (value.length / 4) * 3 - base64Padding(value);
  if (byteLength === 0) {
    throw new ValidationException(`${path}: decoded attachment is empty`);
  }
  if (byteLength > FEED_ATTACHMENT_MAX_BYTES) {
    throw new ValidationException(
      `${path}: decoded attachment is ${byteLength} bytes; max is ${FEED_ATTACHMENT_MAX_BYTES} bytes (20 MB)`,
    );
  }
  return new Uint8Array(Buffer.from(value, 'base64'));
}

function assertAttachmentSize(path: string, label: string, byteLength: number): void {
  if (byteLength === 0) {
    throw new ValidationException(`${path}: ${label} is empty`);
  }
  if (byteLength > FEED_ATTACHMENT_MAX_BYTES) {
    throw new ValidationException(
      `${path}: ${label} is ${byteLength} bytes; max is ${FEED_ATTACHMENT_MAX_BYTES} bytes (20 MB)`,
    );
  }
}

function prepareInlineAttachment(
  attachment: ParsedInlineAttachment,
  index: number,
): PreparedFeedAttachment {
  const bytes = decodeAttachmentBase64(`attachments.${index}.dataBase64`, attachment.dataBase64);
  return {
    name: attachment.name,
    mediaType: attachment.mediaType ?? 'application/octet-stream',
    bytes,
  };
}

async function readArtifact(
  workflowArtifacts: WorkflowArtifactReader,
  orgId: string,
  artifactId: string,
  path: string,
): Promise<{ artifact: WorkflowArtifactRecord; bytes: Uint8Array }> {
  return await workflowArtifacts.readContent({ orgId, artifactId }).catch((error: unknown) => {
    if (error instanceof WorkflowArtifactNotFoundException) {
      throw new ValidationException(
        `${path}: workflow artifact not found in org ${orgId}: ${artifactId}`,
      );
    }
    throw error;
  });
}

function artifactNameOf(
  attachment: ParsedArtifactAttachment,
  artifact: WorkflowArtifactRecord,
): string {
  if (attachment.name !== undefined) {
    return attachment.name;
  }
  const artifactName = artifact.name?.trim();
  return artifactName !== undefined && artifactName.length > 0 ? artifactName : artifact.id;
}

function artifactMediaTypeOf(
  attachment: ParsedArtifactAttachment,
  artifact: WorkflowArtifactRecord,
): string {
  if (attachment.mediaType !== undefined) {
    return attachment.mediaType;
  }
  const contentType = artifact.contentType?.trim();
  return contentType !== undefined && contentType.length > 0
    ? contentType
    : 'application/octet-stream';
}

async function prepareArtifactAttachment(
  workflowArtifacts: WorkflowArtifactReader,
  orgId: string,
  attachment: ParsedArtifactAttachment,
  index: number,
): Promise<PreparedFeedAttachment> {
  const path = `attachments.${index}.artifactId`;
  const { artifact, bytes } = await readArtifact(
    workflowArtifacts,
    orgId,
    attachment.artifactId,
    path,
  );
  assertAttachmentSize(path, `workflow artifact ${attachment.artifactId}`, bytes.byteLength);
  return {
    name: artifactNameOf(attachment, artifact),
    mediaType: artifactMediaTypeOf(attachment, artifact),
    bytes,
  };
}

export async function prepareFeedAttachments(
  workflowArtifacts: WorkflowArtifactReader,
  orgId: string,
  attachments: readonly ParsedFeedAttachment[],
): Promise<PreparedFeedAttachment[]> {
  const prepared: PreparedFeedAttachment[] = [];
  for (let index = 0; index < attachments.length; index += 1) {
    const attachment = attachments[index];
    if (attachment === undefined) {
      continue;
    }
    const item =
      attachment.kind === 'inline'
        ? prepareInlineAttachment(attachment, index)
        : await prepareArtifactAttachment(workflowArtifacts, orgId, attachment, index);
    prepared.push(item);
  }
  return prepared;
}
