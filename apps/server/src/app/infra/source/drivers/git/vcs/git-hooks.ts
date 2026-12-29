import type { Dirent, Stats } from 'node:fs';
import { chmod, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  GIT_HOOK_CONTENT_MAX,
  GIT_HOOKS_CUSTOM_PATH_MAX,
  GIT_STANDARD_HOOKS,
} from '@harnesys/studio-shared';
import type {
  GitHookContent,
  GitHookInfo,
  GitHooksMode,
  GitHooksState,
} from '../../../../../domain/source/git-vcs.types.ts';
import { execGit, execGitTrim } from './git-exec.ts';

const HOOK_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const DISABLED_HOOKS_PATH = '/dev/null';
const SAVED_HOOKS_PATH_KEY = 'harnesys.savedHooksPath';
const STANDARD_HOOKS = new Set<string>(GIT_STANDARD_HOOKS);

export function validateHookName(name: string): string {
  if (!HOOK_NAME_RE.test(name)) {
    throw new Error(`invalid hook name: ${name}`);
  }
  return name;
}

export function validateHooksPath(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > GIT_HOOKS_CUSTOM_PATH_MAX) {
    throw new Error(`invalid hooks path: ${value}`);
  }
  if (
    /[\0\r\n]/.test(trimmed) ||
    /^[A-Za-z]:/.test(trimmed) ||
    path.posix.isAbsolute(trimmed) ||
    path.win32.isAbsolute(trimmed) ||
    trimmed.startsWith('~') ||
    isDisabledHooksPath(trimmed)
  ) {
    throw new Error(`invalid hooks path: ${value}`);
  }
  const cleaned = trimmed.replace(/[\\/]+$/, '');
  if (
    cleaned.length === 0 ||
    cleaned === '.' ||
    cleaned.split(/[\\/]+/).some((segment) => segment === '..' || segment === '.')
  ) {
    throw new Error(`invalid hooks path: ${value}`);
  }
  return cleaned;
}

function isDisabledHooksPath(value: string): boolean {
  return value.trim() === DISABLED_HOOKS_PATH || /^nul$/i.test(value.trim());
}

function validateHookContent(content: string): string {
  if (content.includes('\0')) {
    throw new Error('invalid hook content');
  }
  if (Buffer.byteLength(content, 'utf8') > GIT_HOOK_CONTENT_MAX) {
    throw new Error(`hook content exceeds ${GIT_HOOK_CONTENT_MAX} bytes`);
  }
  if (content.trim().length === 0) {
    throw new Error('hook content is required');
  }
  return content;
}

async function readGitConfig(cwd: string, key: string, localOnly = false): Promise<string | null> {
  const args = ['config', ...(localOnly ? ['--local'] : []), '--get', key];
  const res = await execGit(cwd, args);
  if (res.code !== 0) {
    return null;
  }
  const value = res.stdout.trim();
  return value.length > 0 ? value : null;
}

async function writeLocalConfig(cwd: string, key: string, value: string): Promise<void> {
  const res = await execGit(cwd, ['config', '--local', key, value]);
  if (res.code !== 0) {
    throw new Error((res.stderr || res.stdout).trim() || `git config failed (${res.code})`);
  }
}

async function removeLocalConfig(cwd: string, key: string): Promise<void> {
  const res = await execGit(cwd, ['config', '--local', '--unset', key]);
  if (res.code !== 0 && res.code !== 5) {
    throw new Error((res.stderr || res.stdout).trim() || `git config --unset failed (${res.code})`);
  }
}

async function defaultHooksDir(cwd: string): Promise<string> {
  const raw = await execGitTrim(cwd, ['rev-parse', '--git-path', 'hooks']);
  if (!raw) {
    throw new Error('not a git repository');
  }
  return path.isAbsolute(raw) ? raw : path.resolve(cwd, raw);
}

async function resolveHooksDir(cwd: string, customPath: string | null): Promise<string> {
  if (customPath === null) {
    return defaultHooksDir(cwd);
  }
  return path.resolve(cwd, customPath);
}

function displayHooksDir(cwd: string, dir: string): string {
  const relative = path.relative(cwd, dir);
  if (relative.length > 0 && !relative.startsWith('..') && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join('/');
  }
  return dir;
}

async function listHooksIn(dir: string): Promise<GitHookInfo[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (isEnoent(err)) {
      return [];
    }
    throw err;
  }
  const hooks: GitHookInfo[] = [];
  for (const entry of entries) {
    if (!entry.isFile() && !entry.isSymbolicLink()) {
      continue;
    }
    if (!HOOK_NAME_RE.test(entry.name)) {
      continue;
    }
    try {
      const info = await stat(path.join(dir, entry.name));
      if (!info.isFile()) {
        continue;
      }
      hooks.push({
        name: entry.name,
        enabled: (info.mode & 0o111) !== 0,
        size: info.size,
        standard: STANDARD_HOOKS.has(entry.name),
      });
    } catch {
      // The hook disappeared while listing; skip it.
    }
  }
  return hooks.sort((a, b) => a.name.localeCompare(b.name));
}

function isEnoent(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'ENOENT';
}

async function statHookFileOrNull(file: string): Promise<Stats | null> {
  try {
    return await stat(file);
  } catch (err) {
    if (isEnoent(err)) {
      return null;
    }
    throw err;
  }
}

async function statHookFile(file: string, name: string): Promise<Stats> {
  const info = await statHookFileOrNull(file);
  if (info === null) {
    throw new Error(`hook not found: ${name}`);
  }
  return info;
}

interface ResolvedHooks {
  mode: GitHooksMode;
  customPath: string | null;
  savedCustomPath: string | null;
  dir: string;
}

async function resolveHooks(cwd: string): Promise<ResolvedHooks> {
  const effective = await readGitConfig(cwd, 'core.hooksPath');
  const disabled = effective !== null && isDisabledHooksPath(effective);
  const saved = disabled ? await readGitConfig(cwd, SAVED_HOOKS_PATH_KEY, true) : null;
  let mode: GitHooksMode = 'default';
  if (disabled) {
    mode = 'disabled';
  } else if (effective !== null) {
    mode = 'custom';
  }
  const customPath = mode === 'custom' ? effective : null;
  const targetPath = disabled ? saved : effective;
  const dir = await resolveHooksDir(cwd, targetPath);
  return { mode, customPath, savedCustomPath: saved, dir };
}

export async function getHooks(cwd: string): Promise<GitHooksState> {
  const resolved = await resolveHooks(cwd);
  const hooks = await listHooksIn(resolved.dir);
  return {
    mode: resolved.mode,
    customPath: resolved.customPath,
    savedCustomPath: resolved.savedCustomPath,
    hooksDir: displayHooksDir(cwd, resolved.dir),
    hooks,
  };
}

export async function getHook(cwd: string, name: string): Promise<GitHookContent> {
  const safeName = validateHookName(name);
  const resolved = await resolveHooks(cwd);
  const file = path.join(resolved.dir, safeName);
  const info = await statHookFile(file, safeName);
  if (!info.isFile()) {
    throw new Error(`hook not found: ${safeName}`);
  }
  if (info.size > GIT_HOOK_CONTENT_MAX) {
    throw new Error(`hook content exceeds ${GIT_HOOK_CONTENT_MAX} bytes`);
  }
  const content = await readFile(file, 'utf8');
  return { name: safeName, content, enabled: (info.mode & 0o111) !== 0 };
}

export async function putHook(
  cwd: string,
  name: string,
  input: { content?: string; enabled?: boolean },
): Promise<void> {
  const safeName = validateHookName(name);
  const resolved = await resolveHooks(cwd);
  const file = path.join(resolved.dir, safeName);
  const existing = await statHookFileOrNull(file);
  if (existing !== null) {
    if (input.content !== undefined) {
      await writeFile(file, validateHookContent(input.content), 'utf8');
    }
    if (input.enabled !== undefined) {
      await chmod(file, input.enabled ? 0o755 : 0o644);
    }
    return;
  }
  if (input.content === undefined) {
    throw new Error('hook content is required');
  }
  const content = validateHookContent(input.content);
  await mkdir(resolved.dir, { recursive: true });
  await writeFile(file, content, {
    encoding: 'utf8',
    mode: input.enabled === false ? 0o644 : 0o755,
  });
  await chmod(file, input.enabled === false ? 0o644 : 0o755);
}

export async function deleteHook(cwd: string, name: string): Promise<void> {
  const safeName = validateHookName(name);
  const resolved = await resolveHooks(cwd);
  try {
    await unlink(path.join(resolved.dir, safeName));
  } catch (err) {
    if (isEnoent(err)) {
      throw new Error(`hook not found: ${safeName}`);
    }
    throw err;
  }
}

export async function setHooksConfig(
  cwd: string,
  input: { mode: GitHooksMode; path?: string },
): Promise<void> {
  if (input.mode === 'default') {
    await removeLocalConfig(cwd, 'core.hooksPath');
    await removeLocalConfig(cwd, SAVED_HOOKS_PATH_KEY);
    return;
  }
  if (input.mode === 'custom') {
    const customPath = validateHooksPath(input.path ?? '');
    await mkdir(path.resolve(cwd, customPath), { recursive: true });
    await writeLocalConfig(cwd, 'core.hooksPath', customPath);
    await removeLocalConfig(cwd, SAVED_HOOKS_PATH_KEY);
    return;
  }
  const effective = await readGitConfig(cwd, 'core.hooksPath');
  if (effective !== null && !isDisabledHooksPath(effective)) {
    await writeLocalConfig(cwd, SAVED_HOOKS_PATH_KEY, effective);
  } else if (effective === null) {
    await removeLocalConfig(cwd, SAVED_HOOKS_PATH_KEY);
  }
  await writeLocalConfig(cwd, 'core.hooksPath', DISABLED_HOOKS_PATH);
}
