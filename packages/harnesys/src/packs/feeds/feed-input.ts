import { parseAttachments } from './feed-attachments.ts';
import type { FeedsPackAttachmentInput, FeedsPackSeverity } from './port.ts';

export {
  FEED_ATTACHMENT_MEDIA_TYPE_MAX,
  FEED_ATTACHMENT_NAME_MAX,
  FEED_ATTACHMENTS_MAX,
} from './feed-attachments.ts';

export const FEED_ACTIONS = ['list', 'post'] as const;
export type FeedAction = (typeof FEED_ACTIONS)[number];

export const FEED_SEVERITIES = ['info', 'success', 'warning', 'error'] as const;
export const FEED_BLOCK_TYPES = [
  'markdown',
  'status',
  'fields',
  'metrics',
  'link',
  'code',
  'checklist',
  'attachments',
  'divider',
] as const;

export const FEED_TITLE_MAX = 200;
export const FEED_BODY_MAX = 100_000;
export const FEED_BLOCKS_MAX = 100;
export const FEED_TAGS_MAX = 30;
export const FEED_TAG_MAX = 80;

export const FEED_TOOL_DESCRIPTION =
  'Read and post to org activity feeds by action. Feeds are user-authored timelines over one org event stream; agents publish agent.post entries. action "list" returns the shared org feeds available for targeting as { items: [{ id, name, description, visibility }] }; action "post" publishes one immutable agent.post entry with title (1..200 chars), optional markdown body and/or structured blocks (rendered by the web UI), optional severity, tags, target feedIds and attachments (max 10). Without feedIds the entry is published to the org stream and delivered to every personal or shared feed whose rules match agent.post (users filter by event type, agent and tags), which is recommended for personal report feeds. With feedIds (shared org feed ids from action "list") the entry is delivered only to those shared org feeds. Supported blocks: markdown{text}, status{label,tone}, fields{fields:[{label,value,href?}]}, metrics{items:[{label,value,hint?}]}, link{label,href,description?}, code{code,language?}, checklist{items:[{text,done}]}, attachments{items:[{attachmentId,caption?}]}, divider. Each attachment is either inline binary { name, mediaType?, dataBase64 } (strict base64, decoded size 1 byte..20 MB) or a workflow artifact promotion { artifactId, name?, mediaType? } (artifact file is copied into feed storage so it survives workflow artifact retention/expiry; name and mediaType default to the artifact name/content type). Write in agent voice as a concise summary or report for people; posted content is immutable and cannot be edited or deleted. The agent actor, agent id and current thread come from the run scope; do not pass actor identity. "list" is a read; "post" is a write.';

export interface FeedToolInput {
  action?: unknown;
  title?: unknown;
  body?: unknown;
  blocks?: unknown;
  severity?: unknown;
  tags?: unknown;
  feedIds?: unknown;
  attachments?: unknown;
}

export type ParsedFeedAction =
  | { action: 'list' }
  | {
      action: 'post';
      title: string;
      body?: string;
      blocks?: unknown[];
      severity?: FeedsPackSeverity;
      tags?: string[];
      feedIds?: string[];
      attachments?: FeedsPackAttachmentInput[];
    };

type OptionalResult<T> = { value: T | undefined } | { error: string };

export function isFeedAction(value: unknown): value is FeedAction {
  return typeof value === 'string' && (FEED_ACTIONS as readonly unknown[]).includes(value);
}

export function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${FEED_ACTIONS.join(', ')}. Use action "list" to see shared org feeds, or action "post" with title (and optional body/blocks) to publish an agent report.`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTitle(raw: unknown): string | { error: string } {
  if (typeof raw !== 'string') {
    return { error: 'action "post" requires title (1..200 characters).' };
  }
  const title = raw.trim();
  if (title.length < 1 || title.length > FEED_TITLE_MAX) {
    return { error: 'action "post" requires title (1..200 characters).' };
  }
  return title;
}

function parseBody(raw: unknown): OptionalResult<string> {
  if (raw === undefined) {
    return { value: undefined };
  }
  if (typeof raw !== 'string') {
    return { error: 'action "post" field body must be a markdown string.' };
  }
  if (raw.length > FEED_BODY_MAX) {
    return {
      error: `action "post" field body must be at most ${FEED_BODY_MAX} characters.`,
    };
  }
  return { value: raw };
}

function parseBlocks(raw: unknown): OptionalResult<unknown[]> {
  if (raw === undefined) {
    return { value: undefined };
  }
  if (!Array.isArray(raw)) {
    return {
      error: `action "post" field blocks must be an array of block objects with type one of: ${FEED_BLOCK_TYPES.join(', ')}.`,
    };
  }
  if (raw.length > FEED_BLOCKS_MAX) {
    return { error: `action "post" field blocks allows at most ${FEED_BLOCKS_MAX} blocks.` };
  }
  for (let index = 0; index < raw.length; index += 1) {
    const block = raw[index];
    if (!isPlainObject(block) || typeof block.type !== 'string') {
      return {
        error: `action "post" field blocks[${index}] must be a block object with type one of: ${FEED_BLOCK_TYPES.join(', ')}.`,
      };
    }
    if (!(FEED_BLOCK_TYPES as readonly string[]).includes(block.type)) {
      return {
        error: `action "post" field blocks[${index}].type is ${JSON.stringify(block.type)}; supported block types: ${FEED_BLOCK_TYPES.join(', ')}.`,
      };
    }
  }
  return { value: raw };
}

function parseSeverity(raw: unknown): OptionalResult<FeedsPackSeverity> {
  if (raw === undefined) {
    return { value: undefined };
  }
  if (typeof raw !== 'string' || !(FEED_SEVERITIES as readonly string[]).includes(raw)) {
    return {
      error: `action "post" field severity must be one of: ${FEED_SEVERITIES.join(', ')}.`,
    };
  }
  return { value: raw as FeedsPackSeverity };
}

function parseTags(raw: unknown): OptionalResult<string[]> {
  if (raw === undefined) {
    return { value: undefined };
  }
  if (!Array.isArray(raw)) {
    return {
      error: `action "post" field tags must be an array of non-empty strings (1..${FEED_TAG_MAX} chars, max ${FEED_TAGS_MAX} tags).`,
    };
  }
  if (raw.length > FEED_TAGS_MAX) {
    return { error: `action "post" field tags allows at most ${FEED_TAGS_MAX} tags.` };
  }
  const tags: string[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const tag = raw[index];
    const trimmed = typeof tag === 'string' ? tag.trim() : '';
    if (trimmed.length < 1 || trimmed.length > FEED_TAG_MAX) {
      return {
        error: `action "post" field tags[${index}] must be a non-empty string of at most ${FEED_TAG_MAX} characters.`,
      };
    }
    tags.push(trimmed);
  }
  return { value: tags };
}

function parseFeedIds(raw: unknown): OptionalResult<string[]> {
  if (raw === undefined) {
    return { value: undefined };
  }
  if (!Array.isArray(raw)) {
    return {
      error:
        'action "post" field feedIds must be an array of shared org feed ids from action "list"; omit feedIds to publish to every feed matching agent.post rules.',
    };
  }
  if (raw.length === 0) {
    return {
      error:
        'action "post" field feedIds must contain at least one shared org feed id; omit feedIds to publish to every feed matching agent.post rules.',
    };
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < raw.length; index += 1) {
    const value = raw[index];
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed.length < 1) {
      return {
        error: `action "post" field feedIds[${index}] must be a non-empty shared org feed id from action "list".`,
      };
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      ids.push(trimmed);
    }
  }
  return { value: ids };
}

function parsePostAction(input: FeedToolInput): ParsedFeedAction | { error: string } {
  const title = parseTitle(input.title);
  if (typeof title !== 'string') {
    return title;
  }
  const body = parseBody(input.body);
  if ('error' in body) {
    return body;
  }
  const blocks = parseBlocks(input.blocks);
  if ('error' in blocks) {
    return blocks;
  }
  const severity = parseSeverity(input.severity);
  if ('error' in severity) {
    return severity;
  }
  const tags = parseTags(input.tags);
  if ('error' in tags) {
    return tags;
  }
  const feedIds = parseFeedIds(input.feedIds);
  if ('error' in feedIds) {
    return feedIds;
  }
  const attachments = parseAttachments(input.attachments);
  if ('error' in attachments) {
    return attachments;
  }
  return {
    action: 'post',
    title,
    ...(body.value !== undefined ? { body: body.value } : {}),
    ...(blocks.value !== undefined ? { blocks: blocks.value } : {}),
    ...(severity.value !== undefined ? { severity: severity.value } : {}),
    ...(tags.value !== undefined ? { tags: tags.value } : {}),
    ...(feedIds.value !== undefined ? { feedIds: feedIds.value } : {}),
    ...(attachments.value !== undefined ? { attachments: attachments.value } : {}),
  };
}

export function parseFeedAction(raw: unknown): ParsedFeedAction | { error: string } {
  const input = (raw ?? {}) as FeedToolInput;
  if (input.action === 'list') {
    return { action: 'list' };
  }
  if (input.action !== 'post') {
    return { error: invalidActionError(input.action) };
  }
  return parsePostAction(input);
}
