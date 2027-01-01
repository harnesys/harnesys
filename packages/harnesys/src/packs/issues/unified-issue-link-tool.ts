import type { JsonSchema } from '../../domain/json-schema.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { DEPENDENCY_TYPES } from './create-issue-tools.ts';
import { createDelegatedActionTool, fieldNames, mergedProperties } from './unified-tool-support.ts';

export const ISSUE_LINK_ACTIONS = [
  'dependency_add',
  'dependency_remove',
  'attachment_add',
] as const;

function dependencyInput(
  action: 'add' | 'remove',
  fields: Record<string, unknown>,
): Record<string, unknown> {
  const { links, dependencyType, ...rest } = fields;
  const input: Record<string, unknown> = { ...rest, action };
  if (dependencyType !== undefined) {
    input.type = dependencyType;
  }
  if (links !== undefined && Array.isArray(links)) {
    input.links = links.map((entry) => {
      const record = (entry ?? {}) as Record<string, unknown>;
      const { dependencyType: entryType, ...entryRest } = record;
      return {
        ...entryRest,
        action,
        ...(entryType === undefined ? {} : { type: entryType }),
      };
    });
  }
  return input;
}

function issueLinkSchema(tools: readonly ToolDefinition[]): JsonSchema {
  const dependencyEntryProperties = {
    issueId: { type: 'string' },
    dependsOnIssueId: { type: 'string' },
    dependencyType: { type: 'string', enum: [...DEPENDENCY_TYPES] },
  };
  return {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ISSUE_LINK_ACTIONS] },
      ...mergedProperties(tools, ['issue_dependency', 'issue_attachment_add'], ['type']),
      dependencyType: { type: 'string', enum: [...DEPENDENCY_TYPES] },
      links: {
        type: 'array',
        items: {
          type: 'object',
          properties: dependencyEntryProperties,
          required: ['issueId', 'dependsOnIssueId'],
        },
      },
    },
    required: ['action'],
    additionalProperties: false,
  };
}

export function createIssueLinkUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  return createDelegatedActionTool(tools, {
    name: 'issue_links',
    description:
      'Manage issue dependencies and attachments by action. Load the issue-ops skill; references/tools.md maps fields and batches.\n' +
      'dependency_add/dependency_remove(issueId,dependsOnIssueId,dependencyType?|links) attachment_add(issueId,filePath,sourceRoot?,name?|attachments)\n' +
      'Same results as standalone issue_dependency and issue_attachment_add (deprecated).',
    input: issueLinkSchema(tools),
    actions: ISSUE_LINK_ACTIONS,
    fields: {
      dependency_add: ['issueId', 'dependsOnIssueId', 'dependencyType', 'links'],
      dependency_remove: ['issueId', 'dependsOnIssueId', 'dependencyType', 'links'],
      attachment_add: fieldNames(tools, 'issue_attachment_add'),
    },
    required: { dependency_add: [], dependency_remove: [], attachment_add: [] },
    sideEffect: 'write',
    sideEffectFor: () => 'write',
    delegate: (action, fields) => {
      if (action === 'dependency_add') {
        return { toolName: 'issue_dependency', input: dependencyInput('add', fields) };
      }
      if (action === 'dependency_remove') {
        return { toolName: 'issue_dependency', input: dependencyInput('remove', fields) };
      }
      return { toolName: 'issue_attachment_add', input: fields };
    },
  });
}
