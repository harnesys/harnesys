import { type AddonContext, AddonError, type ToolHandler } from '@harnesys/sdk';
import {
  accessContextOf,
  blockedError,
  type GmailAccessPolicy,
  hasBlockedLabels,
  wireBlocked,
  withAccessExclusions,
} from './gmail-access.ts';
import { decodeBase64Url, GMAIL_API, gmailJson } from './gmail-client.ts';
import {
  type GmailMessageMeta,
  type GmailMessageSummary,
  type GmailMessageWire,
  type GmailThreadWire,
  messageMetaOf,
  messageSummaryOf,
  resolveAttachment,
  threadMessagesOf,
} from './gmail-message.ts';
import { absoluteSavePathOf } from './save-path.ts';
import { sendGmailMessage } from './send.ts';

const SEARCH_MAX = 25;
const DEFAULT_SEARCH_MAX = 10;
const SEARCH_PAGE_SIZE = 25;
const SEARCH_MAX_PAGES = 4;
const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024;
const WRITE_CHUNK_BYTES = 4 * 1024 * 1024;
const METADATA_HEADERS = ['Subject', 'From', 'Date'];

interface MessageListWire {
  messages?: Array<{ id?: string; threadId?: string }>;
  nextPageToken?: string;
}

interface AttachmentWire {
  data?: string;
  size?: number;
}

interface SearchPage {
  metas: GmailMessageMeta[];
  nextPageToken: string | undefined;
}

interface SearchPageInput {
  ctx: AddonContext;
  account: { accountId?: string };
  policy: GmailAccessPolicy;
  resolvedAccountId: string | undefined;
  query: string;
  pageSize: number;
  pageToken: string | undefined;
}

async function searchPageOf({
  ctx,
  account,
  policy,
  resolvedAccountId,
  query,
  pageSize,
  pageToken,
}: SearchPageInput): Promise<SearchPage> {
  const pageTokenPart =
    pageToken === undefined ? '' : `&pageToken=${encodeURIComponent(pageToken)}`;
  const list = await gmailJson<MessageListWire>(ctx, {
    ...account,
    url: `${GMAIL_API}/messages?q=${encodeURIComponent(query)}&maxResults=${pageSize}${pageTokenPart}`,
  });
  const ids = (list.messages ?? [])
    .map((entry) => entry.id)
    .filter((id): id is string => typeof id === 'string' && id !== '');
  const format = policy.blockedTerms.length > 0 ? 'full' : 'metadata';
  const metadataQuery =
    format === 'metadata' ? `&metadataHeaders=${METADATA_HEADERS.join('&metadataHeaders=')}` : '';
  const wires = await Promise.all(
    ids.map((id) =>
      gmailJson<GmailMessageWire>(ctx, {
        ...account,
        url: `${GMAIL_API}/messages/${encodeURIComponent(id)}?format=${format}${metadataQuery}`,
      }),
    ),
  );
  const metas = wires
    .filter((wire) => !wireBlocked(policy, resolvedAccountId, wire))
    .map(messageMetaOf);
  return {
    metas,
    nextPageToken: typeof list.nextPageToken === 'string' ? list.nextPageToken : undefined,
  };
}

const searchMessages: ToolHandler = async (input: Record<string, unknown>, ctx: AddonContext) => {
  const query = requiredTextOf(input, 'query');
  const maxResults = Math.min(maxResultsOf(input, DEFAULT_SEARCH_MAX), SEARCH_MAX);
  const requestedAccountId = optionalTextOf(input, 'accountId');
  const account = requestedAccountId === undefined ? {} : { accountId: requestedAccountId };
  const { policy, accountId } = await accessContextOf(ctx, requestedAccountId);
  const effectiveQuery = withAccessExclusions(query, policy);
  const labelFiltered = hasBlockedLabels(policy, accountId);
  const pageSize = labelFiltered ? SEARCH_PAGE_SIZE : maxResults;
  const maxPages = labelFiltered ? SEARCH_MAX_PAGES : 1;
  const metas: GmailMessageMeta[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < maxPages && metas.length < maxResults; page += 1) {
    const result = await searchPageOf({
      ctx,
      account,
      policy,
      resolvedAccountId: accountId,
      query: effectiveQuery,
      pageSize,
      pageToken,
    });
    metas.push(...result.metas.slice(0, maxResults - metas.length));
    pageToken = result.nextPageToken;
    if (pageToken === undefined) {
      break;
    }
  }
  return { messages: metas } satisfies { messages: GmailMessageMeta[] };
};

const readMessage: ToolHandler = async (input: Record<string, unknown>, ctx: AddonContext) => {
  const messageId = requiredTextOf(input, 'messageId');
  const { policy, accountId } = await accessContextOf(ctx, optionalTextOf(input, 'accountId'));
  const wire = await gmailJson<GmailMessageWire>(ctx, {
    ...accountOf(input),
    url: `${GMAIL_API}/messages/${encodeURIComponent(messageId)}?format=full`,
  });
  if (wireBlocked(policy, accountId, wire)) {
    throw blockedError();
  }
  return { message: messageSummaryOf(wire) } satisfies { message: GmailMessageSummary };
};

const readThread: ToolHandler = async (input: Record<string, unknown>, ctx: AddonContext) => {
  const threadId = requiredTextOf(input, 'threadId');
  const { policy, accountId } = await accessContextOf(ctx, optionalTextOf(input, 'accountId'));
  const wire = await gmailJson<GmailThreadWire>(ctx, {
    ...accountOf(input),
    url: `${GMAIL_API}/threads/${encodeURIComponent(threadId)}?format=full`,
  });
  if ((wire.messages ?? []).some((message) => wireBlocked(policy, accountId, message))) {
    throw blockedError();
  }
  return { threadId, messages: threadMessagesOf(wire) } satisfies {
    threadId: string;
    messages: GmailMessageSummary[];
  };
};

const sendMessage: ToolHandler = async (input: Record<string, unknown>, ctx: AddonContext) => {
  const to = requiredTextOf(input, 'to');
  const subject = requiredTextOf(input, 'subject');
  const body = requiredTextOf(input, 'body');
  const cc = optionalTextOf(input, 'cc');
  await accessContextOf(ctx, optionalTextOf(input, 'accountId'));
  const sent = await sendGmailMessage(ctx, { to, subject, body, cc, ...accountOf(input) });
  const meta = messageMetaOf(sent);
  await ctx.log.info('gmail message sent', { messageId: meta.id, threadId: meta.threadId });
  return { id: meta.id, threadId: meta.threadId } satisfies { id: string; threadId: string };
};

const saveAttachment: ToolHandler = async (input: Record<string, unknown>, ctx: AddonContext) => {
  const messageId = requiredTextOf(input, 'messageId');
  const path = absoluteSavePathOf(requiredTextOf(input, 'path'));
  const account = accountOf(input);
  const { policy, accountId } = await accessContextOf(ctx, optionalTextOf(input, 'accountId'));
  const wire = await gmailJson<GmailMessageWire>(ctx, {
    ...account,
    url: `${GMAIL_API}/messages/${encodeURIComponent(messageId)}?format=full`,
  });
  if (wireBlocked(policy, accountId, wire)) {
    throw blockedError();
  }
  const attachment = resolveAttachment(wire, {
    attachmentId: optionalTextOf(input, 'attachmentId'),
    partId: optionalTextOf(input, 'partId'),
    filename: optionalTextOf(input, 'filename'),
  });
  const payload = await gmailJson<AttachmentWire>(ctx, {
    ...account,
    url: `${GMAIL_API}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachment.attachmentId)}`,
  });
  if (typeof payload.data !== 'string') {
    throw new AddonError('invalid_response', { detail: 'Gmail attachment has no data' });
  }
  const bytes = decodeBase64Url(payload.data);
  if (bytes.byteLength === 0) {
    throw new AddonError('invalid_response', { detail: 'Gmail attachment is empty' });
  }
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new AddonError('invalid_params', {
      detail: `attachment is ${bytes.byteLength} bytes; only attachments up to ${MAX_ATTACHMENT_BYTES} bytes are supported`,
    });
  }
  let offset = 0;
  while (offset < bytes.byteLength) {
    const chunk = bytes.subarray(offset, Math.min(offset + WRITE_CHUNK_BYTES, bytes.byteLength));
    await ctx.files.write({
      path,
      data: Buffer.from(chunk).toString('base64'),
      ...(offset === 0 ? {} : { append: true }),
    });
    offset += chunk.byteLength;
  }
  const attached = await ctx.files.attach({
    path,
    name: attachment.filename,
    mediaType: attachment.mimeType,
  });
  await ctx.log.info('gmail attachment saved', {
    messageId,
    partId: attachment.partId,
    path: attached.path,
    size: attached.sizeBytes,
  });
  return {
    ok: true,
    path: attached.path,
    name: attached.name,
    mediaType: attached.mediaType,
    kind: attached.kind,
    sizeBytes: attached.sizeBytes,
    link: attached.link,
  };
};

export const gmailTools: Record<string, ToolHandler> = {
  search_messages: searchMessages,
  read_message: readMessage,
  read_thread: readThread,
  send_message: sendMessage,
  save_attachment: saveAttachment,
};

function accountOf(input: Record<string, unknown>): { accountId?: string } {
  const accountId = optionalTextOf(input, 'accountId');
  return accountId === undefined ? {} : { accountId };
}

function maxResultsOf(input: Record<string, unknown>, fallback: number): number {
  const raw = input.maxResults;
  if (typeof raw !== 'number' || !Number.isInteger(raw)) {
    return fallback;
  }
  return Math.min(Math.max(1, raw), SEARCH_MAX);
}

function requiredTextOf(input: Record<string, unknown>, key: string): string {
  const value = optionalTextOf(input, key);
  if (value === undefined) {
    throw new AddonError('invalid_params', { detail: `${key} is required` });
  }
  return value;
}

function optionalTextOf(input: Record<string, unknown>, key: string): string | undefined {
  const raw = input[key];
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new AddonError('invalid_params', { detail: `${key} must be a string` });
  }
  return raw === '' ? undefined : raw;
}
