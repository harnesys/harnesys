import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueDependencyType, IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from './batch.ts';
import { DEPENDENCY_TYPES } from './create-issue-tools.ts';
import { runGuard } from './run-guard.ts';
export interface CreateIssueLinkToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}
interface IssueDependencyEntry {
  issueId: string;
  action: 'add' | 'remove';
  dependsOnIssueId: string;
  type?: IssueDependencyType;
}
interface IssueDependencyToolInput extends Partial<IssueDependencyEntry> {
  links?: IssueDependencyEntry[];
}
interface IssueAttachmentEntry {
  issueId: string;
  sourceRoot?: string;
  filePath: string;
  name?: string;
}
interface IssueAttachmentToolInput extends Partial<IssueAttachmentEntry> {
  attachments?: IssueAttachmentEntry[];
}
const issueDependencyProperties = {
  issueId: { type: 'string' },
  action: { type: 'string', enum: ['add', 'remove'] },
  dependsOnIssueId: { type: 'string' },
  type: { type: 'string', enum: DEPENDENCY_TYPES },
};
const issueAttachmentProperties = {
  issueId: { type: 'string' },
  sourceRoot: {
    type: 'string',
    description:
      'Absolute source root from source_list for a live pointer; omit to snapshot a file from the run root',
  },
  filePath: {
    type: 'string',
    description:
      'File path relative to sourceRoot for a live pointer, or relative to the run root when sourceRoot is omitted',
  },
  name: { type: 'string' },
};
export function createIssueLinkTools(deps: CreateIssueLinkToolsParams): ToolDefinition[] {
  const dependencyEntry = async (scope: CapabilityScope, entry: IssueDependencyEntry) => {
    if (entry.action === 'remove') {
      await deps.issues.removeDependency(scope, entry.issueId, entry.dependsOnIssueId);
      return {
        ok: true,
        action: 'remove',
        issueId: entry.issueId,
        dependsOnIssueId: entry.dependsOnIssueId,
      };
    }
    await deps.issues.addDependency(scope, entry.issueId, entry.dependsOnIssueId, entry.type);
    return {
      ok: true,
      action: 'add',
      issueId: entry.issueId,
      dependsOnIssueId: entry.dependsOnIssueId,
    };
  };
  const attachmentEntry = (scope: CapabilityScope, entry: IssueAttachmentEntry) =>
    deps.issues.addSourceAttachment(scope, entry.issueId, {
      ...(entry.sourceRoot !== undefined ? { sourceRoot: entry.sourceRoot } : {}),
      filePath: entry.filePath,
      name: entry.name,
    });
  return [
    tool('issue_dependency', {
      sideEffect: 'write',
      group: 'issues',
      description: `Add or remove (action) a dependency of this issue on another (type, default blocks). Open blocks dependencies suppress agent firing when the issue enters a started column (the move itself is allowed). One issueId/dependsOnIssueId or a links batch ({ linked, failed }).`,
      input: {
        type: 'object',
        properties: {
          ...issueDependencyProperties,
          links: {
            type: 'array',
            items: {
              type: 'object',
              properties: issueDependencyProperties,
              required: ['issueId', 'action', 'dependsOnIssueId'],
            },
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueDependencyToolInput;
          if (input.links !== undefined) {
            if (input.issueId !== undefined || input.dependsOnIssueId !== undefined) {
              throw new Error('Provide either issueId/dependsOnIssueId or links, not both');
            }
            const outcome = await runBatch(
              input.links,
              'links',
              (entry) => dependencyEntry(scope, entry),
              (entry, error) => ({
                issueId: entry.issueId,
                action: entry.action,
                dependsOnIssueId: entry.dependsOnIssueId,
                error,
              }),
            );
            return { linked: outcome.done, failed: outcome.failed };
          }
          if (
            input.issueId === undefined ||
            input.action === undefined ||
            input.dependsOnIssueId === undefined
          ) {
            throw new Error('Provide issueId, action and dependsOnIssueId, or a links array');
          }
          return await dependencyEntry(scope, {
            ...input,
            issueId: input.issueId,
            action: input.action,
            dependsOnIssueId: input.dependsOnIssueId,
          });
        }),
    }),
    tool('issue_attachment_add', {
      sideEffect: 'write',
      group: 'issues',
      description: `Attach a file to an issue. With sourceRoot (the absolute source root from source_list) and a filePath relative to it, the attachment is a live pointer into that source. Omit sourceRoot to snapshot a filePath relative to the current run root — the thread directory your file tools write to — so the copy outlives the run. issue_get lists each attachment with its source name, source root and relative path. One issueId/filePath or an attachments batch ({ attached, failed }).`,
      input: {
        type: 'object',
        properties: {
          ...issueAttachmentProperties,
          attachments: {
            type: 'array',
            items: {
              type: 'object',
              properties: issueAttachmentProperties,
              required: ['issueId', 'filePath'],
            },
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueAttachmentToolInput;
          if (input.attachments !== undefined) {
            if (input.issueId !== undefined || input.filePath !== undefined) {
              throw new Error('Provide either issueId/filePath or attachments, not both');
            }
            const outcome = await runBatch(
              input.attachments,
              'attachments',
              (entry) => attachmentEntry(scope, entry),
              (entry, error) => ({ issueId: entry.issueId, filePath: entry.filePath, error }),
            );
            return { attached: outcome.done, failed: outcome.failed };
          }
          if (input.issueId === undefined || input.filePath === undefined) {
            throw new Error('Provide issueId and filePath, or an attachments array');
          }
          return await attachmentEntry(scope, {
            ...input,
            issueId: input.issueId,
            filePath: input.filePath,
          });
        }),
    }),
  ];
}
