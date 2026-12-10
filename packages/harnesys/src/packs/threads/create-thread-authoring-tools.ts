import type { UpdateThreadMetaBody, UpdateThreadPolicyBody } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ThreadCreateInput, ThreadsPort, ThreadUpdateInput } from '../../ports/threads.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateThreadAuthoringToolsParams {
  threads: ThreadsPort;
  resolveScope: () => CapabilityScope;
}

interface ThreadUpdateToolInput {
  threadId: string;
  title?: string;
  icon?: string | null;
  color?: string | null;
  issueId?: string | null;
  policy?: UpdateThreadPolicyBody;
}

interface ThreadDeleteToolInput {
  threadId: string;
}

function metaOf(input: ThreadUpdateToolInput): UpdateThreadMetaBody | undefined {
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

function updateInputOf(input: ThreadUpdateToolInput): {
  threadId: string;
  body: ThreadUpdateInput;
} {
  const { threadId, title: _title, icon: _icon, color: _color, ...rest } = input;
  const meta = metaOf(input);
  return { threadId, body: { ...rest, ...(meta === undefined ? {} : { meta }) } };
}

export function createThreadAuthoringTools(
  deps: CreateThreadAuthoringToolsParams,
): ToolDefinition[] {
  return [
    tool('threads_create', {
      group: 'thread',
      operations: ['write'],
      sideEffect: 'write',
      description:
        'Create a thread. You are its owner; agentIds names the agents that run in it (agents_list ids, not actor ids). kind "chat" holds exactly one agent — you — so omit kind/agentIds; kind "group" needs two or more agentIds and is the way to run several agents together. issueId binds the new thread to that issue (exactly one agent). title defaults to a placeholder. Returns the thread summary.',
      input: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 120 },
          kind: {
            type: 'string',
            enum: ['chat', 'group'],
            description:
              'chat = one agent (you); group = two or more agents. Defaults to group when agentIds has two or more, otherwise chat.',
          },
          agentIds: {
            type: 'array',
            items: { type: 'string' },
            maxItems: 20,
            description:
              'Agents that run in the thread (agents_list ids). A chat thread accepts only you; a group thread needs at least two.',
          },
          issueId: {
            type: 'string',
            description:
              'Bind the new thread to this issue; an issue thread runs exactly one agent.',
          },
          icon: { type: 'string', minLength: 1, maxLength: 64 },
          color: {
            type: 'string',
            pattern: '^#[0-9a-fA-F]{6}$',
            description: 'Hex color, e.g. #4f46e5',
          },
        },
        required: [],
        additionalProperties: false,
      },
      execute: async (raw) =>
        runGuard(async () => {
          if (deps.threads.create === undefined) {
            throw new Error(
              'threads_create is unavailable: thread authoring is not wired on this host',
            );
          }
          return await deps.threads.create(deps.resolveScope(), raw as ThreadCreateInput);
        }),
    }),
    tool('threads_update', {
      group: 'thread',
      operations: ['write'],
      sideEffect: 'write',
      description:
        'Update a thread you are a member of: title, icon/color (null clears), policy (responderMode, mentionGating, history*, contextFiles, autoReplyAgentId), or issueId (a uuid binds the thread to that issue, null unbinds). Omitted fields stay as they are. Returns the thread summary.',
      input: {
        type: 'object',
        properties: {
          threadId: { type: 'string', description: 'Thread id from threads_list.' },
          title: { type: 'string', minLength: 1, maxLength: 120 },
          icon: { type: 'string', nullable: true, maxLength: 64 },
          color: { type: 'string', nullable: true, pattern: '^#[0-9a-fA-F]{6}$' },
          issueId: { type: 'string', nullable: true },
          policy: {
            type: 'object',
            description: 'Partial policy patch; fields not passed stay as they are.',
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
        required: ['threadId'],
        additionalProperties: false,
      },
      execute: async (raw) =>
        runGuard(async () => {
          if (deps.threads.update === undefined) {
            throw new Error(
              'threads_update is unavailable: thread authoring is not wired on this host',
            );
          }
          const { threadId, body } = updateInputOf(raw as ThreadUpdateToolInput);
          return await deps.threads.update(deps.resolveScope(), threadId, body);
        }),
    }),
    tool('threads_delete', {
      group: 'thread',
      operations: ['write'],
      sideEffect: 'destructive',
      description:
        'Delete a thread you own, permanently: its run history, attachments and plan go with it; agents and automations that targeted it lose their wake target. Returns { threadId, deleted: true }.',
      input: {
        type: 'object',
        properties: {
          threadId: { type: 'string', minLength: 1, description: 'Thread id from threads_list.' },
        },
        required: ['threadId'],
        additionalProperties: false,
      },
      execute: async (raw) =>
        runGuard(async () => {
          if (deps.threads.remove === undefined) {
            throw new Error(
              'threads_delete is unavailable: thread authoring is not wired on this host',
            );
          }
          const { threadId } = raw as ThreadDeleteToolInput;
          await deps.threads.remove(deps.resolveScope(), threadId);
          return { threadId, deleted: true };
        }),
    }),
  ];
}
