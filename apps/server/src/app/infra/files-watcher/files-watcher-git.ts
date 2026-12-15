import { watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { ProjectFileEvent } from '@harnesys/studio-shared';
import { FILES_WATCHER_COALESCE_MS } from '../../../const.ts';
import { trace } from '../../libs/trace.ts';

const GIT_ROOT_NAMES = new Set([
  'HEAD',
  'HEAD.lock',
  'index',
  'index.lock',
  'packed-refs',
  'packed-refs.lock',
  'FETCH_HEAD',
  'ORIG_HEAD',
  'MERGE_HEAD',
  'CHERRY_PICK_HEAD',
  'REBASE_HEAD',
  'AUTO_MERGE',
  'AUTO_MERGE.lock',
  'config',
  'config.lock',
  'info',
  'commondir',
]);
const GIT_FILE_TARGETS = ['HEAD', 'index', 'packed-refs', 'config'];

export interface GitWatch {
  close(): void;
}

export interface GitWatchInput {
  sourceId: string;
  projectRoot: string;
  onEvent: (event: ProjectFileEvent) => void;
  onChange: () => void;
}

interface GitTargets {
  gitDir: string;
  commonDir: string;
}

export async function startGitWatcher(input: GitWatchInput): Promise<GitWatch> {
  const targets = await resolveGitTargets(input.projectRoot).catch(() => null);
  if (!targets) {
    return { close: () => undefined };
  }
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const watchers: Array<ReturnType<typeof watch>> = [];
  const schedule = () => {
    if (closed || timer) {
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      if (closed) {
        return;
      }
      trace('files-watcher', 'git change', { projectId: input.sourceId });
      try {
        input.onEvent({ kind: 'change', dir: '.git', name: 'HEAD' });
      } catch (err) {
        trace('files-watcher', 'git listener error', { error: String(err) });
      }
      input.onChange();
    }, FILES_WATCHER_COALESCE_MS);
  };
  const addWatcher = (
    target: string,
    options: { recursive: boolean },
    isRelevant: (name: string) => boolean,
  ) => {
    try {
      const watcher = watch(target, options, (_eventType, filename) => {
        if (!filename) {
          schedule();
          return;
        }
        const name = filename.replace(/\\/g, '/');
        if (isRelevant(name)) {
          schedule();
        }
      });
      watcher.on('error', (err) => {
        trace('files-watcher', 'git watcher error', {
          projectId: input.sourceId,
          target,
          error: String(err),
        });
      });
      watchers.push(watcher);
    } catch (err) {
      trace('files-watcher', 'git watcher failed', {
        projectId: input.sourceId,
        target,
        error: String(err),
      });
    }
  };
  addWatcher(targets.gitDir, { recursive: false }, (name) => GIT_ROOT_NAMES.has(name));
  if (targets.commonDir !== targets.gitDir) {
    addWatcher(targets.commonDir, { recursive: false }, (name) => GIT_ROOT_NAMES.has(name));
  }
  const refsTargets = new Set([join(targets.gitDir, 'refs'), join(targets.commonDir, 'refs')]);
  for (const refsDir of refsTargets) {
    if (await pathExists(refsDir)) {
      addWatcher(refsDir, { recursive: true }, () => true);
    }
  }
  for (const fileName of GIT_FILE_TARGETS) {
    const filePath = join(targets.gitDir, fileName);
    if (await pathExists(filePath)) {
      addWatcher(filePath, { recursive: false }, () => true);
    }
  }
  trace('files-watcher', 'git watcher started', {
    projectId: input.sourceId,
    target: targets.gitDir,
    commonDir: targets.commonDir,
    watchers: watchers.length,
  });
  return {
    close() {
      if (closed) {
        return;
      }
      closed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      for (const watcher of watchers) {
        try {
          watcher.close();
        } catch {}
      }
      watchers.length = 0;
    },
  };
}

async function resolveGitTargets(projectPath: string): Promise<GitTargets | null> {
  const gitPath = join(projectPath, '.git');
  const info = await stat(gitPath);
  let gitDir = gitPath;
  if (info.isFile()) {
    const content = await readFile(gitPath, 'utf8').catch(() => '');
    const match = content.match(/gitdir:\s*(.+)/);
    const gitdir = match?.[1]?.trim();
    if (!gitdir) {
      return null;
    }
    gitDir = gitdir.startsWith('/') ? gitdir : resolve(projectPath, gitdir);
  }
  let commonDir = gitDir;
  const commondir = await readFile(join(gitDir, 'commondir'), 'utf8').catch(() => '');
  const commonPath = commondir.trim();
  if (commonPath) {
    commonDir = commonPath.startsWith('/') ? commonPath : resolve(gitDir, commonPath);
  }
  return { gitDir, commonDir };
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
