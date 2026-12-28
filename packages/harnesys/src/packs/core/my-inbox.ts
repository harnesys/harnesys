import type { CapabilityScope } from '../../domain/pack.ts';
import type { InboxToolPort } from '../../ports/inbox.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';

export interface MyInboxToolDeps {
  inbox: InboxToolPort;
  resolveScope: () => CapabilityScope;
}

interface MyInboxInput {
  action: 'list' | 'acknowledge';
  ids?: string[];
  limit?: number;
  includeRead?: boolean;
}

export const MY_INBOX_DESCRIPTION =
  'Read and acknowledge the acting agent inbox. action=list returns the latest notifications and marks them delivered (deliveredAt); each item carries shared=true for org notices (shared across the org, never acknowledged here) and shared=false for personal notifications, plus the source name and absolute sourcePath when the run host can resolve one, else both null with sourceUnavailable=true. action=acknowledge takes ids from a previous list and marks personal ids read (readAt); shared org notices and ids not owned by you are skipped and reported in skipped. Pass limit (1-50, default 20) and includeRead=true to list items already read.';

export function myInboxTool(deps: MyInboxToolDeps): ToolDefinition {
  return tool('my_inbox', {
    group: 'core',
    description: MY_INBOX_DESCRIPTION,
    // Reading/acknowledging the agent's own inbox is a core loop action with no user-facing risk;
    // the write side effect only records delivery/read timestamps and never blocks non-interactive runs.
    operations: ['read'],
    sideEffect: 'write',
    input: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'acknowledge'],
          description: 'list pending notifications or acknowledge ids from a previous list.',
        },
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Notification ids returned by my_inbox action=list.',
        },
        limit: {
          type: 'number',
          description: 'Maximum items for action=list (1-50, default 20).',
        },
        includeRead: {
          type: 'boolean',
          description: 'Include already-read notifications in action=list. Default false.',
        },
      },
      required: ['action'],
    },
    execute: async (raw) => {
      try {
        return await runMyInbox(deps, (raw ?? {}) as MyInboxInput);
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'my_inbox failed' };
      }
    },
  });
}

async function runMyInbox(deps: MyInboxToolDeps, input: MyInboxInput) {
  const scope = deps.resolveScope();
  if (input.action === 'acknowledge') {
    const ids = input.ids ?? [];
    if (ids.length === 0) {
      return { error: 'my_inbox acknowledge needs ids from a previous list result' };
    }
    return await deps.inbox.acknowledge(scope, ids);
  }
  return await deps.inbox.list(scope, {
    ...(input.limit === undefined ? {} : { limit: input.limit }),
    ...(input.includeRead === undefined ? {} : { includeRead: input.includeRead }),
  });
}
