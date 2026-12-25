import type { CapabilityScope } from '../../domain/pack.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  FEED_ACTIONS,
  FEED_ATTACHMENT_MEDIA_TYPE_MAX,
  FEED_ATTACHMENT_NAME_MAX,
  FEED_ATTACHMENTS_MAX,
  FEED_BLOCK_TYPES,
  FEED_BLOCKS_MAX,
  FEED_BODY_MAX,
  FEED_SEVERITIES,
  FEED_TAG_MAX,
  FEED_TAGS_MAX,
  FEED_TITLE_MAX,
  FEED_TOOL_DESCRIPTION,
  type FeedToolInput,
  type ParsedFeedAction,
  parseFeedAction,
} from './feed-input.ts';
import type { FeedsPackPort, FeedsPackPostInput } from './port.ts';

export {
  FEED_ACTIONS,
  FEED_ATTACHMENTS_MAX,
  FEED_BLOCK_TYPES,
  FEED_SEVERITIES,
  FEED_TOOL_DESCRIPTION,
  type FeedAction,
} from './feed-input.ts';

export interface FeedToolsDeps {
  feeds: FeedsPackPort;
  resolveScope: () => CapabilityScope;
}

function operationsForAction(action: unknown): string[] {
  if (action === 'list') {
    return ['read'];
  }
  if (action === 'post') {
    return ['write'];
  }
  return [];
}

function sideEffectForAction(action: unknown): SideEffect {
  return action === 'list' ? 'read' : 'write';
}

function feedToolSchema() {
  return {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: [...FEED_ACTIONS],
        description:
          'list = list shared org feeds available for targeting (read); post = publish an agent.post entry (write, needs title).',
      },
      title: {
        type: 'string',
        minLength: 1,
        maxLength: FEED_TITLE_MAX,
        description: 'Entry title (1..200 chars). Required for post.',
      },
      body: {
        type: 'string',
        maxLength: FEED_BODY_MAX,
        description: 'Optional markdown body for post. Pair with blocks for richer reports.',
      },
      blocks: {
        type: 'array',
        maxItems: FEED_BLOCKS_MAX,
        items: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: [...FEED_BLOCK_TYPES],
              description: 'Block type.',
            },
          },
          required: ['type'],
        },
        description:
          'Optional rich blocks rendered by the web UI for post: markdown{text}, status{label,tone: neutral|info|success|warning|error}, fields{fields:[{label,value,href?}]}, metrics{items:[{label,value,hint?}]}, link{label,href,description?}, code{code,language?}, checklist{items:[{text,done}]}, attachments{items:[{attachmentId,caption?}]}, divider.',
      },
      severity: {
        type: 'string',
        enum: [...FEED_SEVERITIES],
        description:
          'Optional entry severity for post: info, success, warning or error (default info).',
      },
      tags: {
        type: 'array',
        maxItems: FEED_TAGS_MAX,
        items: { type: 'string', minLength: 1, maxLength: FEED_TAG_MAX },
        description: `Optional tags (max ${FEED_TAGS_MAX}) for feed rule matching and filtering.`,
      },
      feedIds: {
        type: 'array',
        minItems: 1,
        items: { type: 'string', minLength: 1 },
        description:
          'Optional shared org feed ids from action "list" to target. Omit to publish to every feed whose rules match agent.post (personal feeds included).',
      },
      attachments: {
        type: 'array',
        maxItems: FEED_ATTACHMENTS_MAX,
        description:
          'Optional post attachments (max 10). Each item is either inline binary { name, mediaType?, dataBase64 } (strict base64, decoded size 1 byte..20 MB) or a workflow artifact promotion { artifactId, name?, mediaType? } (bytes copied into feed storage so they survive artifact retention/expiry; name and mediaType default to the artifact name/content type).',
        items: {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              minLength: 1,
              maxLength: FEED_ATTACHMENT_NAME_MAX,
              description:
                'File name. Required for inline dataBase64 attachments; optional override for artifact attachments.',
            },
            mediaType: {
              type: 'string',
              minLength: 1,
              maxLength: FEED_ATTACHMENT_MEDIA_TYPE_MAX,
              description:
                'Optional MIME type. Defaults to application/octet-stream for inline data, or the artifact content type for artifact promotion.',
            },
            dataBase64: {
              type: 'string',
              minLength: 1,
              description:
                'Inline attachment bytes as strict padded base64 (standard alphabet, no whitespace).',
            },
            artifactId: {
              type: 'string',
              minLength: 1,
              description:
                'Workflow artifact id to promote into the feed entry attachment; bytes are copied so the attachment survives artifact retention or expiry.',
            },
          },
          minProperties: 1,
          additionalProperties: false,
        },
      },
    },
    required: ['action'],
    additionalProperties: false,
  };
}

async function runGuard<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

function postInputOf(
  scope: CapabilityScope,
  parsed: Extract<ParsedFeedAction, { action: 'post' }>,
): FeedsPackPostInput {
  const agentName = scope.agentName?.trim();
  return {
    orgId: scope.orgId,
    agentId: scope.agentId,
    ...(agentName !== undefined && agentName.length > 0 ? { agentName } : {}),
    threadId: scope.threadId,
    title: parsed.title,
    ...(parsed.body !== undefined ? { body: parsed.body } : {}),
    ...(parsed.blocks !== undefined ? { blocks: parsed.blocks } : {}),
    ...(parsed.severity !== undefined ? { severity: parsed.severity } : {}),
    ...(parsed.tags !== undefined ? { tags: parsed.tags } : {}),
    ...(parsed.feedIds !== undefined ? { feedIds: parsed.feedIds } : {}),
    ...(parsed.attachments !== undefined ? { attachments: parsed.attachments } : {}),
  };
}

export function createFeedTools(deps: FeedToolsDeps): ToolDefinition[] {
  return [
    tool('feed', {
      group: 'feeds',
      description: FEED_TOOL_DESCRIPTION,
      operations: ['read', 'write'],
      operationsFor: (input) => operationsForAction((input as FeedToolInput | undefined)?.action),
      sideEffect: 'write',
      sideEffectFor: (input) => sideEffectForAction((input as FeedToolInput | undefined)?.action),
      input: feedToolSchema(),
      execute: async (raw) => {
        const parsed = parseFeedAction(raw);
        if ('error' in parsed) {
          return parsed;
        }
        const scope = deps.resolveScope();
        return await runGuard(async () => {
          if (parsed.action === 'list') {
            return await deps.feeds.listFeeds({
              orgId: scope.orgId,
              agentId: scope.agentId,
            });
          }
          return await deps.feeds.post(postInputOf(scope, parsed));
        });
      },
    }),
  ];
}
