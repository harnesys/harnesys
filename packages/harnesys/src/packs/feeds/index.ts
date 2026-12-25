import { definePack } from '../../domain/pack.ts';
import type { FeedsPackPort } from './port.ts';
import { createFeedTools, FEED_TOOL_DESCRIPTION } from './tools.ts';

export interface FeedsPackPorts {
  feeds: FeedsPackPort;
}

export const feedsCapability = definePack<FeedsPackPorts, Record<string, unknown>>({
  name: 'feeds',
  version: '1.0.0',
  description: 'Activity feeds: feed (list shared org feeds or post agent reports)',
  icon: 'rss',
  meta: {
    tools: [
      {
        name: 'feed',
        description: FEED_TOOL_DESCRIPTION,
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: [...createFeedTools({ feeds: ctx.ports.feeds, resolveScope: () => ctx.scope })],
    skills: [],
  }),
});

export type {
  FeedsPackArtifactAttachmentInput,
  FeedsPackAttachmentInput,
  FeedsPackFeed,
  FeedsPackInlineAttachmentInput,
  FeedsPackListInput,
  FeedsPackListResult,
  FeedsPackPort,
  FeedsPackPostInput,
  FeedsPackPostResult,
  FeedsPackSeverity,
} from './port.ts';
export {
  createFeedTools,
  FEED_ACTIONS,
  FEED_ATTACHMENTS_MAX,
  FEED_BLOCK_TYPES,
  FEED_SEVERITIES,
  FEED_TOOL_DESCRIPTION,
  type FeedAction,
  type FeedToolsDeps,
} from './tools.ts';
