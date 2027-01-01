import type { JsonSchema } from '../../domain/json-schema.ts';
import type { SideEffect, ToolDefinition } from '../../ports/tools.ts';
import {
  createDelegatedActionTool,
  fieldNames,
  mergedProperties,
  requiredFields,
} from './unified-tool-support.ts';

export const ISSUE_EDIT_ACTIONS = ['update', 'move', 'archive', 'unarchive'] as const;
export const ISSUE_DISPATCH_ACTIONS = ['assign', 'escalate', 'nudge', 'redispatch'] as const;

function issueEditSchema(tools: readonly ToolDefinition[]): JsonSchema {
  return {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ISSUE_EDIT_ACTIONS] },
      ...mergedProperties(tools, ['issue_update', 'issue_move', 'issue_archive'], ['archived']),
    },
    required: ['action'],
    additionalProperties: false,
  };
}

export function createIssueEditUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  return createDelegatedActionTool(tools, {
    name: 'issue_edit',
    description:
      'Edit or move issue cards by action. Load the issue-ops skill; references/tools.md maps fields, batches and limits.\n' +
      'update(issueId|updates) move(issueId,to|moves,preview?) archive(issueId|issueIds) unarchive(issueId|issueIds)\n' +
      'Same results as standalone issue_update/issue_move/issue_archive (deprecated).',
    input: issueEditSchema(tools),
    actions: ISSUE_EDIT_ACTIONS,
    fields: {
      update: fieldNames(tools, 'issue_update'),
      move: fieldNames(tools, 'issue_move'),
      archive: ['issueId', 'issueIds'],
      unarchive: ['issueId', 'issueIds'],
    },
    required: { update: [], move: [], archive: [], unarchive: [] },
    sideEffect: 'write',
    sideEffectFor: () => 'write',
    delegate: (action, fields) => {
      switch (action) {
        case 'update':
          return { toolName: 'issue_update', input: fields };
        case 'move':
          return { toolName: 'issue_move', input: fields };
        case 'archive':
          return { toolName: 'issue_archive', input: { ...fields, archived: true } };
        default:
          return { toolName: 'issue_archive', input: { ...fields, archived: false } };
      }
    },
  });
}

function issueDispatchSchema(tools: readonly ToolDefinition[]): JsonSchema {
  return {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ISSUE_DISPATCH_ACTIONS] },
      ...mergedProperties(tools, [
        'issue_assign',
        'issue_escalate',
        'issue_nudge',
        'issue_redispatch',
      ]),
    },
    required: ['action'],
    additionalProperties: false,
  };
}

function dispatchSideEffect(action: unknown, input: Record<string, unknown>): SideEffect {
  if (action === 'escalate') {
    return input.confirm === true ? 'write' : 'read';
  }
  return 'write';
}

export function createIssueDispatchUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  return createDelegatedActionTool(tools, {
    name: 'issue_dispatch',
    description:
      'Assign, escalate or re-fire issue dispatch by action. Load the issue-ops skill; references/tools.md maps fields and limits.\n' +
      'assign(issueId,target,note?,stopActiveRun?) escalate(issueId,fire?,confirm?,advance?,event?) nudge(issueId|issueIds) redispatch(issueId,agentId?)\n' +
      'Same results as standalone issue_assign/issue_escalate/issue_nudge/issue_redispatch (deprecated).',
    input: issueDispatchSchema(tools),
    actions: ISSUE_DISPATCH_ACTIONS,
    fields: {
      assign: fieldNames(tools, 'issue_assign'),
      escalate: fieldNames(tools, 'issue_escalate'),
      nudge: fieldNames(tools, 'issue_nudge'),
      redispatch: fieldNames(tools, 'issue_redispatch'),
    },
    required: {
      assign: requiredFields(tools, 'issue_assign'),
      escalate: requiredFields(tools, 'issue_escalate'),
      nudge: [],
      redispatch: requiredFields(tools, 'issue_redispatch'),
    },
    sideEffect: 'write',
    sideEffectFor: dispatchSideEffect,
    delegate: (action, fields) => {
      switch (action) {
        case 'assign':
          return { toolName: 'issue_assign', input: fields };
        case 'escalate':
          return { toolName: 'issue_escalate', input: fields };
        case 'nudge':
          return { toolName: 'issue_nudge', input: fields };
        default:
          return { toolName: 'issue_redispatch', input: fields };
      }
    },
  });
}
