import { existsSync, readFileSync, statSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { ForbiddenException } from '@harnesys/brix';
import type { InstallPluginBody } from '@harnesys/contracts';
import type { CatalogEntry } from 'harnesys/plugins-catalog';
import { findMarketplaceManifest, parseClaudeMarketplace } from 'harnesys/plugins-catalog';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  PluginNotFoundException,
  PluginValidationException,
} from '../../domain/plugin/plugin.error.ts';
import type { PluginRegistryRecord } from '../../domain/plugin/plugin-registries.port.ts';
import { PluginRegistriesPort } from '../../domain/plugin/plugin-registries.port.ts';
import { clonePlugin, removePluginPath, resolveGitSource } from './plugin-git.ts';
import { assertNoEscapingSymlinks, resolveDirectoryInsideRoot } from './plugin-path-guard.ts';

export interface StagedInstallSource {
  /** The plugin directory that contains the manifest and components. */
  dir: string;
  /** Cloned repository root when `dir` is a subdirectory of the checkout. */
  checkoutRoot?: string;
  source: string;
  revision: string;
  registryId?: string;
  catalogPluginName?: string;
  cleanup?: () => Promise<void>;
}

export interface StageInstallSourceOptions {
  /** Must be true (host admin only) to permit local filesystem `body.path` installs. */
  allowLocalPath?: boolean;
  /** Internal test-only opt-in to permit cloning local filesystem git repositories. */
  allowLocalGit?: boolean;
}

type CatalogGitInstallSource =
  | { type: 'github'; repo: string; ref?: string; sha?: string }
  | { type: 'url'; url: string; ref?: string; sha?: string }
  | { type: 'git-subdir'; url: string; path: string; ref?: string; sha?: string };

const RENAMES_CHAIN_MAX = 10;

export async function stageInstallSource(
  body: InstallPluginBody,
  registries: PluginRegistriesPort,
  layout: HostFsLayoutPort,
  orgId: string,
  options?: StageInstallSourceOptions,
): Promise<StagedInstallSource> {
  if (body.registryId !== undefined && body.pluginName !== undefined) {
    return await stageFromCatalog(body.registryId, body.pluginName, registries, layout, orgId);
  }
  const path = body.path?.trim();
  if (path !== undefined && path.length > 0) {
    if (options?.allowLocalPath !== true) {
      throw new ForbiddenException('Host admin role required for local path plugin installation');
    }
    return stageFromPath(path);
  }
  const source = body.source?.trim();
  if (source !== undefined && source.length > 0) {
    return await stageFromGit({
      source,
      ref: body.ref,
      subdirectory: body.subdirectory,
      layout,
      orgId,
      allowLocalGit: options?.allowLocalGit,
    });
  }
  throw new PluginValidationException('Provide path (local directory) or source');
}

function stageFromPath(candidate: string): StagedInstallSource {
  const absolute = resolve(candidate);
  if (!existsSync(absolute) || !statSync(absolute).isDirectory()) {
    throw new PluginValidationException(`plugin path is not a directory: ${absolute}`);
  }
  assertNoEscapingSymlinks(absolute);
  return { dir: absolute, source: absolute, revision: 'local' };
}

interface StageFromGitParams {
  source: string;
  ref: string | undefined;
  subdirectory: string | undefined;
  layout: HostFsLayoutPort;
  orgId: string;
  allowLocalGit?: boolean;
}

async function stageFromGit(params: StageFromGitParams): Promise<StagedInstallSource> {
  const requested = params.source;
  const allowLocalFile = params.allowLocalGit === true;
  const url = resolveGitSource(stripRefSuffix(requested), { allowLocalFile });
  const staged = await cloneStaged({
    url,
    ref: params.ref ?? refFromSuffix(requested),
    layout: params.layout,
    orgId: params.orgId,
    sourceLabel: url,
    allowLocalFile,
  });
  const subdir = params.subdirectory?.trim();
  if (subdir === undefined || subdir.length === 0) {
    return staged;
  }
  try {
    const dir = resolveDirectoryInsideRoot(staged.dir, subdir, 'repository');
    return dir === staged.dir ? staged : { ...staged, dir, checkoutRoot: staged.dir };
  } catch (error) {
    await staged.cleanup?.();
    throw error;
  }
}

function stripRefSuffix(source: string): string {
  const hash = source.lastIndexOf('#');
  if (hash <= 0 || hash === source.length - 1) {
    return source;
  }
  return source.slice(0, hash);
}

function refFromSuffix(source: string): string | undefined {
  const hash = source.lastIndexOf('#');
  if (hash <= 0 || hash === source.length - 1) {
    return undefined;
  }
  return source.slice(hash + 1);
}

interface CloneStagedParams {
  url: string;
  ref: string | undefined;
  layout: HostFsLayoutPort;
  orgId: string;
  sourceLabel: string;
  allowLocalFile?: boolean;
}

async function cloneStaged(params: CloneStagedParams): Promise<StagedInstallSource> {
  const root = join(params.layout.ensurePluginsDir(params.orgId), '__staging');
  const dir = join(root, crypto.randomUUID().replace(/-/g, '').slice(0, 12));
  const { revision } = await clonePlugin({
    source: params.url,
    dest: dir,
    ...(params.ref ? { ref: params.ref } : {}),
    ...(params.allowLocalFile === true ? { allowLocalFile: true } : {}),
  });
  return {
    dir,
    source: params.sourceLabel,
    revision,
    cleanup: async () => {
      await removePluginPath(dir);
    },
  };
}

async function stageFromCatalog(
  registryId: string,
  pluginName: string,
  registries: PluginRegistriesPort,
  layout: HostFsLayoutPort,
  orgId: string,
): Promise<StagedInstallSource> {
  const entry = await findCatalogEntryWithRenames(registries, registryId, pluginName);
  if (entry === undefined) {
    throw new PluginNotFoundException(`catalog plugin not found: ${pluginName}`);
  }
  if (!entry.installable || entry.installSource === undefined) {
    throw new PluginValidationException(
      `plugin ${pluginName} is not installable: ${entry.unsupportedReason ?? 'unsupported source'}`,
    );
  }
  const registry = await registries.findById(registryId);
  if (registry === undefined) {
    throw new PluginNotFoundException(`marketplace not found: ${registryId}`);
  }
  const source = entry.installSource;
  if (source.type === 'relative') {
    return await stageRelative(registry, entry, source);
  }
  if (source.type === 'github' || source.type === 'url' || source.type === 'git-subdir') {
    return await stageCatalogGitSource(source, entry.pluginName, registryId, layout, orgId);
  }
  throw new PluginValidationException(`plugin source type "${source.type}" is not supported`);
}

async function stageCatalogGitSource(
  source: CatalogGitInstallSource,
  pluginName: string,
  registryId: string,
  layout: HostFsLayoutPort,
  orgId: string,
): Promise<StagedInstallSource> {
  const url =
    source.type === 'github' ? resolveGitSource(source.repo) : resolveGitSource(source.url);
  const ref = source.ref ?? source.sha;
  const staged = await cloneStaged({ url, ref, layout, orgId, sourceLabel: url });
  const root = staged.dir;
  try {
    const dir =
      source.type === 'git-subdir'
        ? resolveDirectoryInsideRoot(root, source.path, 'repository')
        : root;
    return {
      ...staged,
      dir,
      ...(dir === root ? {} : { checkoutRoot: root }),
      revision: ref ?? staged.revision,
      registryId,
      catalogPluginName: pluginName,
    };
  } catch (error) {
    await staged.cleanup?.();
    throw error;
  }
}

async function stageRelative(
  registry: PluginRegistryRecord,
  entry: CatalogEntry,
  source: { type: 'relative'; path: string },
): Promise<StagedInstallSource> {
  const original = resolveDirectoryInsideRoot(registry.path, source.path, 'marketplace');
  assertNoEscapingSymlinks(original);
  const base = {
    source: `marketplace:${registry.name}:${entry.pluginName}`,
    revision: registry.revision ?? 'catalog',
    registryId: registry.id,
    catalogPluginName: entry.pluginName,
  };
  if (hasPluginLayout(original) || entry.raw === undefined) {
    return { dir: original, ...base };
  }
  const staged = await stageWithSynthesizedManifest(original, entry.raw);
  return { ...staged, ...base };
}

function hasPluginLayout(dir: string): boolean {
  return existsSync(join(dir, '.claude-plugin')) || existsSync(join(dir, 'plugin.json'));
}

export async function synthesizePluginManifest(
  dir: string,
  raw: Record<string, unknown>,
): Promise<void> {
  const manifest: Record<string, unknown> = {};
  for (const key of ['name', 'description', 'version', 'author']) {
    if (raw[key] !== undefined) {
      manifest[key] = raw[key];
    }
  }
  for (const key of ['lspServers', 'hooks', 'mcpServers']) {
    if (raw[key] !== undefined) {
      manifest[key] = raw[key];
    }
  }
  if (manifest.name === undefined) {
    manifest.name = basename(dir);
  }
  const manifestDir = join(dir, '.claude-plugin');
  await mkdir(manifestDir, { recursive: true });
  await writeFile(
    join(manifestDir, 'plugin.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
}

async function stageWithSynthesizedManifest(
  original: string,
  raw: Record<string, unknown>,
): Promise<StagedInstallSource> {
  assertNoEscapingSymlinks(original);
  const temp = await mkdtemp(join(tmpdir(), 'plugin-stage-'));
  const dir = join(temp, basename(original));
  await mkdir(dirname(dir), { recursive: true });
  await cp(original, dir, { recursive: true });
  await synthesizePluginManifest(dir, raw);
  return {
    dir,
    source: original,
    revision: 'catalog',
    cleanup: async () => {
      await rm(temp, { recursive: true, force: true });
    },
  };
}

export async function findCatalogEntryWithRenames(
  registries: PluginRegistriesPort,
  registryId: string,
  pluginName: string,
): Promise<CatalogEntry | undefined> {
  const direct = await registries.findCatalogEntry(registryId, pluginName);
  if (direct !== undefined) {
    return direct;
  }
  const registry = await registries.findById(registryId);
  const renames = readMarketplaceRenames(registry);
  if (renames === undefined) {
    return undefined;
  }
  let current = pluginName;
  for (let hop = 0; hop < RENAMES_CHAIN_MAX; hop += 1) {
    const next = renames[current];
    if (next === undefined || next === null) {
      return undefined;
    }
    current = next;
    const entry = await registries.findCatalogEntry(registryId, current);
    if (entry !== undefined) {
      return entry;
    }
  }
  return undefined;
}

function readMarketplaceRenames(
  registry: PluginRegistryRecord | undefined,
): Record<string, string | null> | undefined {
  if (registry === undefined || !existsSync(registry.path)) {
    return undefined;
  }
  const location = findMarketplaceManifest(registry.path);
  if (location === undefined) {
    return undefined;
  }
  try {
    const parsed = parseClaudeMarketplace(JSON.parse(readFileSync(location.manifestPath, 'utf8')), {
      rootHint: location.root,
    });
    return parsed.renames;
  } catch {
    return undefined;
  }
}
