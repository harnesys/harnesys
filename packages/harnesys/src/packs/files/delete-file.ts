import { lstat, rm } from 'node:fs/promises';
import { DEFAULT_PATH_BLOCKLIST } from '../../adapters/actions/constants.ts';
import {
  fileAccessGateAll,
  resolveFileTargetNoFollowAsync,
} from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import { firstBlockingPattern } from '../../adapters/actions/path-blocklist.ts';
import { resolveWorkdirPathAsync } from '../../adapters/actions/path-resolve.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { type EntryKind, entryKind } from './entry-kind.ts';
import { allowedGlobMatches } from './glob.ts';
import { CWD_PATH_HINT } from './path-hint.ts';
import { withPathLock, withResolvedPathLock } from './path-lock.ts';

interface DeleteFileInput {
  path?: string;
  paths?: string[];
  pattern?: string;
  recursive?: boolean;
  dry_run?: boolean;
}

interface DeleteFailure {
  path: string;
  error: string;
}

interface DeleteOutcome {
  kind: EntryKind;
  dryRun: boolean;
}

const deletePathTargets = (input: unknown) => deleteTargets(input as DeleteFileInput);

export function deleteFileTool(options: FilesOptions = {}): ToolDefinition {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  return tool('delete_file', {
    group: 'files',
    description:
      'Delete files inside a source granted Write access: one path, a paths batch, or a glob pattern. ' +
      'Pattern deletes are dry-run unless dry_run is false; matches without write access are skipped; directories need recursive: true. ' +
      'Deleting a symlink removes the link itself and never its target. ' +
      CWD_PATH_HINT,
    operations: ['fs.write'],
    sideEffect: 'destructive',
    input: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        paths: { type: 'array', items: { type: 'string' } },
        pattern: { type: 'string' },
        recursive: { type: 'boolean' },
        dry_run: { type: 'boolean' },
      },
    },
    gate: fileAccessGateAll('edit', [deletePathTargets], {
      noFollow: true,
    }),
    pathTargets: [deletePathTargets],
    async execute(input, ctx) {
      const parsed = input as DeleteFileInput;
      return runDelete(parsed, ctx, options, blocklist);
    },
  });
}

async function runDelete(
  parsed: DeleteFileInput,
  ctx: ToolContext,
  options: FilesOptions,
  blocklist: readonly string[],
): Promise<unknown> {
  const modes = modeKeys(parsed);
  if (modes.length !== 1) {
    throw new Error(`Provide exactly one of path, paths, or pattern (got: ${modes.length})`);
  }
  if (parsed.path !== undefined) {
    const outcome = await deleteOneTarget(parsed.path, parsed, ctx, options, blocklist);
    return {
      path: parsed.path,
      kind: outcome.kind,
      deleted: outcome.dryRun ? 0 : 1,
      dry_run: outcome.dryRun,
      ...(outcome.dryRun ? { next: dryRunNext(1) } : {}),
    };
  }
  if (parsed.paths !== undefined) {
    return deleteBatch(parsed.paths, parsed, ctx, options, blocklist);
  }
  return deletePattern(parsed.pattern ?? '', parsed, ctx, options, blocklist);
}

async function deleteBatch(
  targets: string[],
  parsed: DeleteFileInput,
  ctx: ToolContext,
  options: FilesOptions,
  blocklist: readonly string[],
): Promise<unknown> {
  if (targets.length === 0) {
    throw new Error('paths is empty');
  }
  const failed: DeleteFailure[] = [];
  let deleted = 0;
  let dryRun = false;
  for (const target of targets) {
    try {
      const outcome = await deleteOneTarget(target, parsed, ctx, options, blocklist);
      if (outcome.dryRun) {
        dryRun = true;
      } else {
        deleted += 1;
      }
    } catch (error) {
      failed.push({ path: target, error: failureMessage(error) });
    }
  }
  return {
    paths: targets,
    deleted,
    failed,
    dry_run: dryRun,
    ...(dryRun ? { next: dryRunNext(targets.length - failed.length) } : {}),
  };
}

async function deletePattern(
  pattern: string,
  parsed: DeleteFileInput,
  ctx: ToolContext,
  options: FilesOptions,
  blocklist: readonly string[],
): Promise<unknown> {
  const matches = await allowedGlobMatches(ctx, pattern, options, 'edit');
  if (parsed.dry_run !== false) {
    return { pattern, matches, deleted: 0, dry_run: true, next: dryRunNext(matches.length) };
  }
  const failed: DeleteFailure[] = [];
  let deleted = 0;
  for (const match of matches) {
    try {
      const absolute = await resolveFileTargetNoFollowAsync(ctx, match, 'edit', options);
      assertNotBlocked(absolute, match, blocklist);
      await withPathLock(absolute, () => rm(absolute));
      deleted += 1;
    } catch (error) {
      failed.push({ path: match, error: failureMessage(error) });
    }
  }
  return { pattern, matches, deleted, failed, dry_run: false };
}

async function deleteOneTarget(
  target: string,
  parsed: DeleteFileInput,
  ctx: ToolContext,
  options: FilesOptions,
  blocklist: readonly string[],
): Promise<DeleteOutcome> {
  return withResolvedPathLock(
    ctx.cwd,
    target,
    () => resolveFileTargetNoFollowAsync(ctx, target, 'edit', options),
    async (absolute) => {
      await assertNotWorkdirRoot(ctx, absolute, target);
      assertNotBlocked(absolute, target, blocklist);
      const info = await lstat(absolute).catch(() => {
        throw new Error(`Path not found: ${target}`);
      });
      const kind = entryKind(info);
      if (parsed.dry_run === true) {
        return { kind, dryRun: true };
      }
      if (kind === 'dir' && parsed.recursive !== true) {
        throw new Error(
          `Is a directory: ${target}; pass recursive: true to delete it with contents`,
        );
      }
      await rm(absolute, { recursive: parsed.recursive === true });
      return { kind, dryRun: false };
    },
  );
}

function dryRunNext(count: number): string {
  return count === 0
    ? 'Dry run — no targets matched; nothing would be deleted.'
    : `Dry run — nothing was deleted. Re-run with dry_run: false to delete ${count} match${count === 1 ? '' : 'es'}.`;
}

function deleteTargets(parsed: DeleteFileInput): string | string[] | undefined {
  if (parsed.path !== undefined) {
    return parsed.path;
  }
  return parsed.paths;
}

function modeKeys(parsed: DeleteFileInput): string[] {
  const modes: string[] = [];
  if (parsed.path !== undefined) {
    modes.push('path');
  }
  if (parsed.paths !== undefined) {
    modes.push('paths');
  }
  if (parsed.pattern !== undefined) {
    modes.push('pattern');
  }
  return modes;
}

function failureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assertNotBlocked(absolute: string, target: string, blocklist: readonly string[]): void {
  const blocking = firstBlockingPattern(absolute, blocklist);
  if (blocking) {
    throw new Error(`Path is blocked (${blocking}): ${target}`);
  }
}

async function assertNotWorkdirRoot(
  ctx: ToolContext,
  absolute: string,
  target: string,
): Promise<void> {
  const workdir = await resolveWorkdirPathAsync(ctx.cwd, '.');
  if (absolute === workdir) {
    throw new Error(`Refusing to delete the run workdir itself: ${target}`);
  }
}
