import type { UpdateThreadMetaBody, UpdateThreadPolicyBody } from '@harnesys/contracts';
import type { ThreadCreateInput } from '../../ports/threads.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import type { CreateThreadToolsParams } from './create-thread-tools.ts';
import { runGuard } from './run-guard.ts';

export const THREADS_MANAGE_ACTIONS = ['create', 'update', 'delete'] as const;
export type ThreadsManageAction = (typeof THREADS_MANAGE_ACTIONS)[number];

const ACTION_FIELDS: Record<ThreadsManageAction, readonly string[]> = {
  create: ['title', 'kind', 'agentIds', 'issueId', 'icon', 'color'],
  update: ['threadId', 'title', 'icon', 'color', 'issueId', 'policy'],
  delete: ['threadId'],
};

interface ThreadsManageInput {
  action?: unknown;
  threadId?: string;
  title?: string;
  kind?: 'chat' | 'group';
  agentIds?: string[];
  issueId?: string | null;
  icon?: string | null;
  color?: string | null;
  policy?: UpdateThreadPolicyBody;
}

function hasManageAction(value: unknown): value is ThreadsManageAction {
  return (
    typeof value === 'string' && (THREADS_MANAGE_ACTIONS as readonly unknown[]).includes(value)
  );
}

function shown(value: unknown): string {
  return JSON.stringify(value) ?? String(value);
}

function rejectFieldsForAction(input: ThreadsManageInput, action: ThreadsManageAction): void {
  const allowed = new Set<string>(ACTION_FIELDS[action]);
  const rejected = Object.keys(input).filter((key) => key !== 'action' && !allowed.has(key));
  if (rejected.length > 0) {
    throw new Error(
      `threads_manage action "${action}" does not accept ${rejected.join(', ')}; valid fields for "${action}": ${['action', ...allowed].join(', ')}`,
    );
  }
}

function requireThreadId(action: ThreadsManageAction, input: ThreadsManageInput): string {
  const value = input.threadId;
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(
      `threads_manage action "${action}" requires threadId (thread id from threads action "list").`,
    );
  }
  return value;
}

function metaOf(input: ThreadsManageInput): UpdateThreadMetaBody | undefined {
  const { title, icon, color } = input;
  if (title === undefined && icon === undefined && color === undefined) {
    return undefined;
  }
  return {
    ...(title === undefined ? {} : { title }),
    ...(icon === undefined ? {} : { icon }),
    ...(color === undefined ? {} : { color }),
  };
}

function createInputOf(input: ThreadsManageInput): ThreadCreateInput {
  if (input.issueId === null) {
    throw new Error('threads_manage action "create" does not accept issueId null.');
  }
  if (input.icon === null) {
    throw new Error('threads_manage action "create" does not accept icon null.');
  }
  if (input.color === null) {
    throw new Error('threads_manage action "create" does not accept color null.');
  }
  return {
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.kind === undefined ? {} : { kind: input.kind }),
    ...(input.agentIds === undefined ? {} : { agentIds: input.agentIds }),
    ...(input.issueId === undefined ? {} : { issueId: input.issueId }),
    ...(input.icon === undefined ? {} : { icon: input.icon }),
    ...(input.color === undefined ? {} : { color: input.color }),
  };
}

function updateInputOf(input: ThreadsManageInput): {
  meta?: UpdateThreadMetaBody;
  policy?: UpdateThreadPolicyBody;
  issueId?: string | null;
} {
  const meta = metaOf(input);
  return {
    ...(input.issueId === undefined ? {} : { issueId: input.issueId }),
    ...(input.policy === undefined ? {} : { policy: input.policy }),
    ...(meta === undefined ? {} : { meta }),
  };
}

function sideEffectForAction(action: unknown): SideEffect {
  return action === 'delete' ? 'destructive' : 'write';
}

async function executeCreate(
  deps: CreateThreadToolsParams,
  input: ThreadsManageInput,
): Promise<unknown> {
  if (deps.threads.create === undefined) {
    throw new Error(
      'threads_manage action "create" is unavailable: thread authoring is not wired on this host',
    );
  }
  return await deps.threads.create(deps.resolveScope(), createInputOf(input));
}

async function executeUpdate(
  deps: CreateThreadToolsParams,
  input: ThreadsManageInput,
  threadId: string,
): Promise<unknown> {
  if (deps.threads.update === undefined) {
    throw new Error(
      'threads_manage action "update" is unavailable: thread authoring is not wired on this host',
    );
  }
  return await deps.threads.update(deps.resolveScope(), threadId, updateInputOf(input));
}

async function executeDelete(deps: CreateThreadToolsParams, threadId: string): Promise<unknown> {
  if (deps.threads.remove === undefined) {
    throw new Error(
      'threads_manage action "delete" is unavailable: thread authoring is not wired on this host',
    );
  }
  await deps.threads.remove(deps.resolveScope(), threadId);
  return { threadId, deleted: true };
}

async function executeManage(
  deps: CreateThreadToolsParams,
  input: ThreadsManageInput,
): Promise<unknown> {
  if (!hasManageAction(input.action)) {
    throw new Error(
      `unknown action: ${shown(input.action)}; valid actions for threads_manage: ${THREADS_MANAGE_ACTIONS.join(', ')}. Use "create" for a new thread, "update" to patch it, or "delete" to remove it permanently.`,
    );
  }
  rejectFieldsForAction(input, input.action);
  if (input.action === 'create') {
    return await executeCreate(deps, input);
  }
  const threadId = requireThreadId(input.action, input);
  if (input.action === 'update') {
    return await executeUpdate(deps, input, threadId);
  }
  return await executeDelete(deps, threadId);
}

export function createThreadManageTool(deps: CreateThreadToolsParams): ToolDefinition {
  return tool('threads_manage', {
    group: 'thread',
    operations: ['write'],
    operationsFor: (input) =>
      hasManageAction((input as ThreadsManageInput | undefined)?.action) ? ['write'] : [],
    sideEffect: 'destructive',
    sideEffectFor: (input) =>
      sideEffectForAction((input as ThreadsManageInput | undefined)?.action),
    description:
      'Manage threads of this project by administrative action. action "create": create a thread you own (chat holds exactly one agent — you; group needs two or more agentIds; issueId binds it to an issue; title/icon/color optional; returns the thread summary). action "update": patch title, icon/color (null clears), policy (responderMode, mentionGating, history*, contextFiles, autoReplyAgentId) or issueId (uuid binds, null unbinds) of a thread you are a member of; threadId required; omitted fields stay as they are. action "delete": permanently delete a thread you own with its run history, attachments and plan (threadId required, destructive; returns { threadId, deleted: true }). Use threads action list/tail/inbox to inspect threads, threads_history/threads_search for transcripts, threads_wake to message another thread, and threads_member to change group membership.',
    input: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [...THREADS_MANAGE_ACTIONS],
          description:
            'create = new thread; update = patch title/icon/color/policy/issueId; delete = remove permanently (destructive).',
        },
        threadId: {
          type: 'string',
          description: 'Thread id from threads action "list". Required for update and delete.',
        },
        title: {
          type: 'string',
          minLength: 1,
          maxLength: 120,
          description: 'create/update: thread title.',
        },
        kind: {
          type: 'string',
          enum: ['chat', 'group'],
          description:
            'create: chat = one agent (you); group = two or more agents. Defaults to group when agentIds has two or more, otherwise chat.',
        },
        agentIds: {
          type: 'array',
          items: { type: 'string' },
          maxItems: 20,
          description:
            'create: agents that run in the thread (agents_list ids). A chat thread accepts only you; a group thread needs at least two.',
        },
        issueId: {
          type: ['string', 'null'],
          description:
            'create: bind the new thread to this issue (issue thread runs one agent). update: uuid binds, null unbinds.',
        },
        icon: {
          type: ['string', 'null'],
          minLength: 1,
          maxLength: 64,
          description: 'create: thread icon; update: new icon, null clears.',
        },
        color: {
          type: ['string', 'null'],
          pattern: '^#[0-9a-fA-F]{6}$',
          description: 'create/update: hex color, e.g. #4f46e5; update null clears.',
        },
        policy: {
          type: 'object',
          description:
            'update: partial policy patch (responderMode, mentionGating, history*, contextFiles, autoReplyAgentId); fields not passed stay as they are.',
          properties: {
            autoReplyAgentId: { type: 'string', nullable: true },
            mentionGating: { type: 'boolean' },
            responderMode: { type: 'string', enum: ['auto', 'mention'] },
            historyMode: { type: 'string', enum: ['full', 'none', 'last'] },
            historyLast: { type: 'integer', minimum: 0, maximum: 100, nullable: true },
            historyFromRunId: { type: 'string', nullable: true },
            historyFromSeq: { type: 'integer', minimum: 1, nullable: true },
            contextFiles: { type: 'array', items: { type: 'object' }, nullable: true },
          },
          additionalProperties: false,
        },
      },
      required: ['action'],
    },
    execute: async (raw) =>
      runGuard(async () => await executeManage(deps, (raw ?? {}) as ThreadsManageInput)),
  });
}
