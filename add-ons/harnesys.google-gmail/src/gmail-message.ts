import { AddonError } from '@harnesys/sdk';
import { decodeBase64Url } from './gmail-client.ts';

export interface GmailHeaderWire {
  name?: string;
  value?: string;
}

export interface GmailBodyWire {
  attachmentId?: string;
  size?: number;
  data?: string;
}

export interface GmailPartWire {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeaderWire[];
  body?: GmailBodyWire;
  parts?: GmailPartWire[];
}

export interface GmailMessageWire {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPartWire;
}

export interface GmailThreadWire {
  id?: string;
  messages?: GmailMessageWire[];
}

export interface GmailAttachmentRef {
  /** Gmail part id. Stable across message reads. */
  partId: string;
  /** Ephemeral. Gmail returns a new value on every messages.get. */
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface GmailAttachmentSelector {
  attachmentId?: string;
  partId?: string;
  filename?: string;
}

export interface GmailMessageMeta {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export interface GmailMessageSummary extends GmailMessageMeta {
  to: string;
  cc: string;
  body: string;
  attachments: GmailAttachmentRef[];
}

export function messageMetaOf(wire: GmailMessageWire): GmailMessageMeta {
  const headers = wire.payload?.headers ?? [];
  return {
    id: requiredId(wire.id, 'message'),
    threadId: typeof wire.threadId === 'string' ? wire.threadId : '',
    subject: headerOf(headers, 'subject'),
    from: headerOf(headers, 'from'),
    date: headerOf(headers, 'date') || internalDateOf(wire),
    snippet: typeof wire.snippet === 'string' ? wire.snippet : '',
  };
}

export function messageSummaryOf(wire: GmailMessageWire): GmailMessageSummary {
  const headers = wire.payload?.headers ?? [];
  return {
    ...messageMetaOf(wire),
    to: headerOf(headers, 'to'),
    cc: headerOf(headers, 'cc'),
    body: plainTextOf(wire.payload).trim(),
    attachments: attachmentsOf(wire.payload),
  };
}

export function threadMessagesOf(thread: GmailThreadWire): GmailMessageSummary[] {
  return (thread.messages ?? []).map(messageSummaryOf);
}

/**
 * Pick an attachment from a fresh Gmail message.
 * attachmentId is not stable across reads, so a stale id only resolves when the
 * message has exactly one attachment. partId and a unique filename stay valid.
 */
export function resolveAttachment(
  wire: GmailMessageWire,
  selector: GmailAttachmentSelector,
): GmailAttachmentRef {
  const attachments = messageSummaryOf(wire).attachments;
  const messageId = wire.id ?? '';
  if (attachments.length === 0) {
    throw new AddonError('not_found', { detail: `message ${messageId} has no attachments` });
  }
  if (selector.partId !== undefined) {
    return attachmentByPartId(attachments, selector.partId, messageId);
  }
  if (selector.filename !== undefined) {
    return attachmentByFilename(attachments, selector.filename, messageId);
  }
  if (selector.attachmentId !== undefined) {
    return attachmentById(attachments, selector.attachmentId, messageId);
  }
  throw new AddonError('invalid_params', {
    detail: 'partId, filename, or attachmentId is required',
  });
}

function attachmentByPartId(
  attachments: GmailAttachmentRef[],
  partId: string,
  messageId: string,
): GmailAttachmentRef {
  const found = attachments.find((entry) => entry.partId === partId);
  if (found === undefined) {
    throw new AddonError('not_found', {
      detail: `part ${partId} is not an attachment of message ${messageId}. ${attachmentChoices(attachments)}`,
    });
  }
  return found;
}

function attachmentByFilename(
  attachments: GmailAttachmentRef[],
  filename: string,
  messageId: string,
): GmailAttachmentRef {
  const found = attachments.filter((entry) => entry.filename === filename);
  const only = found.length === 1 ? found[0] : undefined;
  if (only !== undefined) {
    return only;
  }
  if (found.length === 0) {
    throw new AddonError('not_found', {
      detail: `filename ${filename} is not an attachment of message ${messageId}. ${attachmentChoices(attachments)}`,
    });
  }
  throw new AddonError('invalid_params', {
    detail: `filename ${filename} matches ${found.length} attachments of message ${messageId}. Pass partId. ${attachmentChoices(found)}`,
  });
}

function attachmentById(
  attachments: GmailAttachmentRef[],
  attachmentId: string,
  messageId: string,
): GmailAttachmentRef {
  const current = attachments.find((entry) => entry.attachmentId === attachmentId);
  const only = attachments.length === 1 ? attachments[0] : undefined;
  const found = current ?? only;
  if (found !== undefined) {
    return found;
  }
  throw new AddonError('not_found', {
    detail: `attachmentId does not match message ${messageId}. Gmail issues a new attachmentId on every read. Pass partId or filename. ${attachmentChoices(attachments)}`,
  });
}

function attachmentChoices(attachments: GmailAttachmentRef[]): string {
  return `Available: ${attachments.map((entry) => `${entry.partId} ${entry.filename}`).join(', ')}`;
}

function requiredId(value: string | undefined, kind: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new AddonError('invalid_response', { detail: `Gmail ${kind} has no id` });
  }
  return value;
}

function headerOf(headers: GmailHeaderWire[], name: string): string {
  const wanted = name.toLowerCase();
  for (const header of headers) {
    if (typeof header.name === 'string' && header.name.toLowerCase() === wanted) {
      return typeof header.value === 'string' ? header.value : '';
    }
  }
  return '';
}

function internalDateOf(wire: GmailMessageWire): string {
  if (typeof wire.internalDate !== 'string' || wire.internalDate === '') {
    return '';
  }
  const ms = Number(wire.internalDate);
  return Number.isNaN(ms) ? '' : new Date(ms).toISOString();
}

function plainTextOf(part: GmailPartWire | undefined): string {
  if (part === undefined) {
    return '';
  }
  const data = part.body?.data;
  if (part.mimeType === 'text/plain' && typeof data === 'string' && data !== '') {
    return new TextDecoder().decode(decodeBase64Url(data));
  }
  for (const child of part.parts ?? []) {
    const text = plainTextOf(child);
    if (text !== '') {
      return text;
    }
  }
  return '';
}

function attachmentsOf(part: GmailPartWire | undefined, fallbackId = '0'): GmailAttachmentRef[] {
  if (part === undefined) {
    return [];
  }
  const found: GmailAttachmentRef[] = [];
  const partId = partIdOf(part, fallbackId);
  const attachmentId = part.body?.attachmentId;
  if (typeof attachmentId === 'string' && attachmentId !== '') {
    found.push({
      partId,
      attachmentId,
      filename:
        typeof part.filename === 'string' && part.filename !== '' ? part.filename : attachmentId,
      mimeType: typeof part.mimeType === 'string' ? part.mimeType : 'application/octet-stream',
      size: typeof part.body?.size === 'number' ? part.body.size : 0,
    });
  }
  const children = part.parts ?? [];
  for (let index = 0; index < children.length; index += 1) {
    found.push(...attachmentsOf(children[index], `${partId}.${index}`));
  }
  return found;
}

function partIdOf(part: GmailPartWire, fallbackId: string): string {
  if (typeof part.partId === 'string' && part.partId !== '') {
    return part.partId;
  }
  return fallbackId;
}
