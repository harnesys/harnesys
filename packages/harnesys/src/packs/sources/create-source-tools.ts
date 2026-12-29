import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  SourcesAttachFolderInput,
  SourcesAttachGitInput,
  SourcesPort,
  SourcesSummary,
  SourcesUiVisibility,
  SourcesUpdateInput,
} from '../../ports/sources.ts';
import {
  type SideEffect,
  type ToolCallGate,
  type ToolDefinition,
  tool,
} from '../../ports/tools.ts';
import { agentSourceError, isSourceDomainError } from '../agent-source-boundary.ts';

export interface CreateSourceToolsParams {
  sources: SourcesPort;
  resolveScope: () => CapabilityScope;
}

const UI_VISIBILITIES: SourcesUiVisibility[] = ['org', 'host'];

export const SOURCE_ACTIONS = ['list', 'attach', 'attach_git', 'update'] as const;
export type SourceAction = (typeof SOURCE_ACTIONS)[number];

interface SourcesToolInput {
  action?: unknown;
  absolutePath?: string;
  path?: string;
  url?: string;
  destinationPath?: string;
  name?: string;
  host?: string;
  branch?: string;
  credRef?: string;
  uiVisibility?: SourcesUiVisibility;
}

function hasAction(value: unknown): value is SourceAction {
  return typeof value === 'string' && (SOURCE_ACTIONS as readonly unknown[]).includes(value);
}

function isWriteAction(action: unknown): boolean {
  return action === 'attach' || action === 'attach_git' || action === 'update';
}

function operationsForAction(action: unknown): string[] {
  if (action === 'list') {
    return ['read'];
  }
  if (isWriteAction(action)) {
    return ['write'];
  }
  return [];
}

function sideEffectForAction(action: unknown): SideEffect {
  return isWriteAction(action) ? 'write' : 'read';
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${SOURCE_ACTIONS.join(', ')}. Use action "list" to read sources, "attach" with absolutePath to connect an existing folder, "attach_git" with url to clone a repository, or "update" with path and name/uiVisibility to reconfigure a connected source.`;
}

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

function pathGate(
  field: string,
  askWhenMissing: boolean,
): (input: unknown) => ToolCallGate | undefined {
  return (input) => {
    const value = (input as Record<string, unknown>)[field];
    if (typeof value === 'string') {
      return { decision: 'ask', subject: { file: { path: value, action: 'edit' } } };
    }
    return askWhenMissing ? { decision: 'ask' } : undefined;
  };
}

function sourceGate(input: unknown): ToolCallGate | undefined {
  const record = (input ?? {}) as Record<string, unknown>;
  if (record.action === 'attach') {
    return pathGate('absolutePath', false)(input);
  }
  if (record.action === 'attach_git') {
    return pathGate('destinationPath', true)(input);
  }
  return undefined;
}

function requireStringField(
  action: SourceAction,
  input: SourcesToolInput,
  field: 'absolutePath' | 'url' | 'path',
  hint: string,
): string {
  const value = input[field];
  if (typeof value !== 'string') {
    throw new Error(`sources action "${action}" requires ${field} (${hint}); retry with ${field}.`);
  }
  return value;
}

async function executeAttach(
  deps: CreateSourceToolsParams,
  input: SourcesToolInput,
): Promise<{ source: SourcesSummary }> {
  const absolutePath = requireStringField(
    'attach',
    input,
    'absolutePath',
    'absolute path of an existing directory on the host',
  );
  const attachInput: SourcesAttachFolderInput = {
    absolutePath,
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.host !== undefined ? { host: input.host } : {}),
    ...(input.uiVisibility !== undefined ? { uiVisibility: input.uiVisibility } : {}),
  };
  const source = await deps.sources.attachFolder(deps.resolveScope(), attachInput);
  return { source };
}

async function executeAttachGit(
  deps: CreateSourceToolsParams,
  input: SourcesToolInput,
): Promise<{ source: SourcesSummary }> {
  const url = requireStringField('attach_git', input, 'url', 'git remote URL');
  const attachInput: SourcesAttachGitInput = {
    url,
    ...(input.destinationPath !== undefined ? { destinationPath: input.destinationPath } : {}),
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.host !== undefined ? { host: input.host } : {}),
    ...(input.branch !== undefined ? { branch: input.branch } : {}),
    ...(input.credRef !== undefined ? { credRef: input.credRef } : {}),
    ...(input.uiVisibility !== undefined ? { uiVisibility: input.uiVisibility } : {}),
  };
  const source = await deps.sources.attachGit(deps.resolveScope(), attachInput);
  return { source };
}

async function executeUpdate(
  deps: CreateSourceToolsParams,
  input: SourcesToolInput,
): Promise<{ source: SourcesSummary }> {
  const path = requireStringField(
    'update',
    input,
    'path',
    'absolute source root from sources action "list", not a worktree path',
  );
  const updateInput: SourcesUpdateInput = {
    path,
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.uiVisibility !== undefined ? { uiVisibility: input.uiVisibility } : {}),
  };
  const source = await deps.sources.update(deps.resolveScope(), updateInput);
  return { source };
}

async function executeSources(deps: CreateSourceToolsParams, raw: unknown): Promise<unknown> {
  const input = (raw ?? {}) as SourcesToolInput;
  const action = input.action;
  if (!hasAction(action)) {
    throw new Error(invalidActionError(action));
  }
  if (action === 'list') {
    const sources = await deps.sources.list(deps.resolveScope());
    return { sources };
  }
  if (action === 'attach') {
    return await executeAttach(deps, input);
  }
  if (action === 'attach_git') {
    return await executeAttachGit(deps, input);
  }
  return await executeUpdate(deps, input);
}

export function createSourceTools(deps: CreateSourceToolsParams): ToolDefinition[] {
  return [
    tool('sources', {
      group: 'sources',
      description:
        'List and configure project sources (connected folders and repositories) by action. action "list" lists the sources with name, absolute path (or null plus pathUnavailable when this run host has no local path: ssh, other-host, not-materialized, legacy), kind (git|folder), host and connection names, isDefault, uiVisibility, vcs and defaultBranch; pass the path to action "update", issue_create/issue_update (sourcePath), knowledge_search/knowledge_read (sourcePath) and attach_file (sourcePath). action "attach" connects an existing folder: absolutePath is required and must be an existing directory on the run host (create it first with the shell tools); optional name (defaults to the folder name), host (this machine\'s configured name or a fleet node name; the local name is matched first; omit for this machine; an SSH connection name is not a host) and uiVisibility (org = whole project default, host = only on its host); requires approval before the folder is connected. action "attach_git" clones a git repository: url is required; optional destinationPath (defaults to the managed sources folder on the run host), name (defaults to the repository name), host (this machine\'s configured name or a fleet node name; omit for this machine; SSH hosts are not supported for git), branch, credRef (stored credential for private repos) and uiVisibility; requires approval before the clone starts. action "update" configures a connected source: path (the absolute source root from action "list", not a worktree path) plus at least one of name and uiVisibility; omitted fields stay unchanged. Returns { sources } for list and { source } for attach/attach_git/update.',
      operations: ['read', 'write'],
      operationsFor: (input) =>
        operationsForAction((input as SourcesToolInput | undefined)?.action),
      sideEffect: 'write',
      sideEffectFor: (input) =>
        sideEffectForAction((input as SourcesToolInput | undefined)?.action),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...SOURCE_ACTIONS],
            description:
              'list = read the project sources (read); attach = connect an existing folder by absolutePath (write, asks approval); attach_git = clone a repository by url (write, asks approval); update = rename or change visibility of a source by path (write).',
          },
          absolutePath: {
            type: 'string',
            description: 'attach: absolute path of an existing directory on the host.',
          },
          path: {
            type: 'string',
            description:
              'update: absolute source root from sources action "list" (not a worktree path).',
          },
          url: { type: 'string', description: 'attach_git: git remote URL.' },
          destinationPath: {
            type: 'string',
            description:
              'attach_git: absolute destination folder; defaults to the managed sources folder.',
          },
          name: {
            type: 'string',
            description:
              'attach/attach_git: display name (defaults to the folder or repository name). update: new display name; omit to leave unchanged.',
          },
          host: {
            type: 'string',
            description:
              "attach/attach_git: this machine's configured name or a fleet node name (local name first); omit for this machine. An SSH connection name is not a host. Git attach is not supported on SSH hosts.",
          },
          branch: { type: 'string', description: 'attach_git: branch to check out.' },
          credRef: {
            type: 'string',
            description: 'attach_git: stored credential reference for private repos.',
          },
          uiVisibility: {
            type: 'string',
            enum: UI_VISIBILITIES,
            description:
              'attach/attach_git/update: org = visible to the whole project, host = only on its host. Defaults to org on attach/attach_git; omit on update to leave unchanged.',
          },
        },
        required: ['action'],
      },
      gate: sourceGate,
      execute: async (raw) => runGuard(async () => await executeSources(deps, raw)),
    }),
  ];
}
