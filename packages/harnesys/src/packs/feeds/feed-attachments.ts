import { FEED_ATTACHMENT_MAX_BYTES } from '@harnesys/contracts';
import type {
  FeedsPackArtifactAttachmentInput,
  FeedsPackAttachmentInput,
  FeedsPackInlineAttachmentInput,
} from './port.ts';

export const FEED_ATTACHMENTS_MAX = 10;
export const FEED_ATTACHMENT_NAME_MAX = 255;
export const FEED_ATTACHMENT_MEDIA_TYPE_MAX = 200;

const STRICT_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export type ParsedAttachmentsResult =
  | { value: FeedsPackAttachmentInput[] | undefined }
  | { error: string };

type ValueResult<T> = { value: T } | { error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function base64DecodedLength(value: string): number {
  return (value.length / 4) * 3 - base64Padding(value);
}

function parseOptionalText(
  raw: unknown,
  path: string,
  maxLength: number,
): ValueResult<string | undefined> {
  if (raw === undefined) {
    return { value: undefined };
  }
  if (typeof raw !== 'string') {
    return { error: `action "post" field ${path} must be a string of 1..${maxLength} characters.` };
  }
  const trimmed = raw.trim();
  if (trimmed.length < 1 || trimmed.length > maxLength) {
    return { error: `action "post" field ${path} must be a string of 1..${maxLength} characters.` };
  }
  return { value: trimmed };
}

function checkAllowedKeys(
  item: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  mode: string,
): { error: string } | undefined {
  for (const key of Object.keys(item)) {
    if (!allowed.includes(key)) {
      return {
        error: `action "post" field ${path}.${key} is not supported for ${mode}.`,
      };
    }
  }
  return undefined;
}

function parseInlineAttachment(
  item: Record<string, unknown>,
  path: string,
): ValueResult<FeedsPackInlineAttachmentInput> {
  const keyError = checkAllowedKeys(
    item,
    ['name', 'mediaType', 'dataBase64'],
    path,
    'an inline dataBase64 attachment',
  );
  if (keyError !== undefined) {
    return keyError;
  }
  const name = parseOptionalText(item.name, `${path}.name`, FEED_ATTACHMENT_NAME_MAX);
  if ('error' in name) {
    return name;
  }
  if (name.value === undefined) {
    return {
      error: `action "post" field ${path}.name is required for an inline dataBase64 attachment (1..${FEED_ATTACHMENT_NAME_MAX} characters).`,
    };
  }
  const mediaType = parseOptionalText(
    item.mediaType,
    `${path}.mediaType`,
    FEED_ATTACHMENT_MEDIA_TYPE_MAX,
  );
  if ('error' in mediaType) {
    return mediaType;
  }
  const dataBase64 = item.dataBase64;
  if (typeof dataBase64 !== 'string' || dataBase64.length === 0) {
    return {
      error: `action "post" field ${path}.dataBase64 must be a non-empty strict base64 string.`,
    };
  }
  if (dataBase64.length % 4 !== 0 || !STRICT_BASE64.test(dataBase64)) {
    return {
      error: `action "post" field ${path}.dataBase64 must be strict base64 (standard alphabet, padded, no whitespace).`,
    };
  }
  const byteLength = base64DecodedLength(dataBase64);
  if (byteLength === 0) {
    return {
      error: `action "post" field ${path}.dataBase64 decoded content must be non-empty.`,
    };
  }
  if (byteLength > FEED_ATTACHMENT_MAX_BYTES) {
    return {
      error: `action "post" field ${path}.dataBase64 decoded attachment is ${byteLength} bytes; max is ${FEED_ATTACHMENT_MAX_BYTES} bytes (20 MB).`,
    };
  }
  return {
    value: {
      name: name.value,
      ...(mediaType.value !== undefined ? { mediaType: mediaType.value } : {}),
      dataBase64,
    },
  };
}

function parseArtifactAttachment(
  item: Record<string, unknown>,
  path: string,
): ValueResult<FeedsPackArtifactAttachmentInput> {
  const keyError = checkAllowedKeys(
    item,
    ['artifactId', 'name', 'mediaType'],
    path,
    'a workflow artifactId attachment',
  );
  if (keyError !== undefined) {
    return keyError;
  }
  const artifactRaw = item.artifactId;
  const artifactId = typeof artifactRaw === 'string' ? artifactRaw.trim() : '';
  if (artifactId.length === 0) {
    return {
      error: `action "post" field ${path}.artifactId must be a non-empty workflow artifact id.`,
    };
  }
  const name = parseOptionalText(item.name, `${path}.name`, FEED_ATTACHMENT_NAME_MAX);
  if ('error' in name) {
    return name;
  }
  const mediaType = parseOptionalText(
    item.mediaType,
    `${path}.mediaType`,
    FEED_ATTACHMENT_MEDIA_TYPE_MAX,
  );
  if ('error' in mediaType) {
    return mediaType;
  }
  return {
    value: {
      artifactId,
      ...(name.value !== undefined ? { name: name.value } : {}),
      ...(mediaType.value !== undefined ? { mediaType: mediaType.value } : {}),
    },
  };
}

function parseAttachmentItem(item: unknown, path: string): ValueResult<FeedsPackAttachmentInput> {
  if (!isPlainObject(item)) {
    return {
      error: `action "post" field ${path} must be an object: either { name, mediaType?, dataBase64 } or { artifactId, name?, mediaType? }.`,
    };
  }
  const hasData = item.dataBase64 !== undefined;
  const hasArtifact = item.artifactId !== undefined;
  if (hasData && hasArtifact) {
    return {
      error: `action "post" field ${path} must set either dataBase64 (inline binary) or artifactId (workflow artifact), not both.`,
    };
  }
  if (!hasData && !hasArtifact) {
    return {
      error: `action "post" field ${path} must set either dataBase64 (inline base64 file) or artifactId (workflow artifact id).`,
    };
  }
  return hasData ? parseInlineAttachment(item, path) : parseArtifactAttachment(item, path);
}

export function parseAttachments(raw: unknown): ParsedAttachmentsResult {
  if (raw === undefined) {
    return { value: undefined };
  }
  if (!Array.isArray(raw)) {
    return {
      error: `action "post" field attachments must be an array of attachment objects (max ${FEED_ATTACHMENTS_MAX}): { name, mediaType?, dataBase64 } or { artifactId, name?, mediaType? }.`,
    };
  }
  if (raw.length > FEED_ATTACHMENTS_MAX) {
    return {
      error: `action "post" field attachments allows at most ${FEED_ATTACHMENTS_MAX} attachments.`,
    };
  }
  const attachments: FeedsPackAttachmentInput[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const parsed = parseAttachmentItem(raw[index], `attachments.${index}`);
    if ('error' in parsed) {
      return parsed;
    }
    attachments.push(parsed.value);
  }
  return { value: attachments };
}
