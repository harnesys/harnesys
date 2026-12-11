import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  SourcesAttachFolderInput,
  SourcesAttachGitInput,
  SourcesPort,
  SourcesUiVisibility,
  SourcesUpdateInput,
} from '../../ports/sources.ts';
import { type ToolCallGate, type ToolDefinition, tool } from '../../ports/tools.ts';
import { agentSourceError, isSourceDomainError } from '../agent-source-boundary.ts';

export interface CreateSourceToolsParams {
  sources: SourcesPort;
  resolveScope: () => CapabilityScope;
}

const UI_VISIBILITIES: SourcesUiVisibility[] = ['org', 'host'];

async function runGuard<T>(fn: () => Promise<T>): Promise<
  | T
  | {
      error: string;
    }
> {
  try {
    return await fn();
  } catch (err) {
    if (isSourceDomainError(err)) {
      return agentSourceError(err);
    }
    return { error: err instanceof Error ? err.message : 'sources tool failed' };
  }
}

function pathGate(field: string): (input: unknown) => ToolCallGate {
  return (input) => {
    const value = (input as Record<string, unknown>)[field];
    return typeof value === 'string'
      ? { decision: 'ask', subject: { file: { path: value, action: 'edit' } } }
      : { decision: 'ask' };
  };
}

export function createSourceTools(deps: CreateSourceToolsParams): ToolDefinition[] {
  return [
    tool('sources_list', {
      group: 'sources',
      description:
        'List sources (connected folders and repositories) of this project with name, absolute path, kind (git|folder), host and connection names, managed workspace flag and default branch. path is null with pathUnavailable when this run host has no local path (ssh, other-host, not-materialized, legacy). Pass the path to sources_update, issue_create/issue_update (sourcePath), knowledge_search/knowledge_read (sourcePath) and attach_file (sourcePath).',
      operations: ['read'],
      sideEffect: 'read',
      input: { type: 'object' },
      execute: async () =>
        runGuard(async () => {
          const sources = await deps.sources.list(deps.resolveScope());
          return { sources };
        }),
    }),
    tool('sources_attach', {
      group: 'sources',
      description:
        'Connect an existing folder as a source of this project so it appears in the Sources list. absolutePath must be an existing directory on the run host (create it first with the shell tools). Optional name defaults to the folder name; optional host is a fleet node or SSH connection name (omit for this machine). Requires approval before the folder is connected.',
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          absolutePath: {
            type: 'string',
            description: 'Absolute path of an existing directory on the host.',
          },
          name: { type: 'string', description: 'Display name. Defaults to the folder name.' },
          host: {
            type: 'string',
            description: 'Host or SSH connection name; omit for this machine.',
          },
          uiVisibility: {
            type: 'string',
            enum: UI_VISIBILITIES,
            description: 'org = visible to the whole project (default), host = only on its host.',
          },
        },
        required: ['absolutePath'],
      },
      gate: pathGate('absolutePath'),
      execute: async (raw) =>
        runGuard(async () => {
          const input = raw as SourcesAttachFolderInput;
          const source = await deps.sources.attachFolder(deps.resolveScope(), input);
          return { source };
        }),
    }),
    tool('sources_attach_git', {
      group: 'sources',
      description:
        'Clone a git repository as a source of this project. url is required; destinationPath defaults to the managed sources folder on the run host; optional name defaults to the repository name; optional host is a fleet node name (omit for this machine; SSH hosts are not supported for git); branch and credRef select the branch and stored credential. Requires approval before the clone starts.',
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Git remote URL.' },
          destinationPath: {
            type: 'string',
            description: 'Absolute destination folder; defaults to the managed sources folder.',
          },
          name: { type: 'string', description: 'Display name. Defaults to the repository name.' },
          host: { type: 'string', description: 'Fleet node name; omit for this machine.' },
          branch: { type: 'string', description: 'Branch to check out.' },
          credRef: {
            type: 'string',
            description: 'Stored credential reference for private repos.',
          },
          uiVisibility: {
            type: 'string',
            enum: UI_VISIBILITIES,
            description: 'org = visible to the whole project (default), host = only on its host.',
          },
        },
        required: ['url'],
      },
      gate: pathGate('destinationPath'),
      execute: async (raw) =>
        runGuard(async () => {
          const input = raw as SourcesAttachGitInput;
          const source = await deps.sources.attachGit(deps.resolveScope(), input);
          return { source };
        }),
    }),
    tool('sources_update', {
      group: 'sources',
      description:
        'Configure a connected source: rename it and/or change its visibility. path is the absolute source root from sources_list (not a worktree path). Omit a field to leave it unchanged.',
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Absolute source root from sources_list.',
          },
          name: { type: 'string', description: 'New display name.' },
          uiVisibility: {
            type: 'string',
            enum: UI_VISIBILITIES,
            description: 'org = visible to the whole project, host = only on its host.',
          },
        },
        required: ['path'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = raw as SourcesUpdateInput;
          const source = await deps.sources.update(deps.resolveScope(), input);
          return { source };
        }),
    }),
  ];
}
