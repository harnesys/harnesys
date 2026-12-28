import { existsSync, mkdirSync, readdirSync, rmSync, type Stats, statSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable, Logger } from '@harnesys/brix';
import type {
  AddonInstallRequest,
  AddonLockEntry,
  AddonLockFile,
  AddonRescanAdded,
  AddonRescanResult,
  InstalledAddonPackage,
} from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import { AddonPackageCatalogPort } from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { computeAddonDigest } from './addon-digest.ts';
import { addonBranding } from './addon-icon.ts';
import { AddonLock, lockEntryFor } from './addon-lock.ts';
import { addonNotes } from './addon-notes.ts';
import {
  addonLockPath,
  addonPackageDir,
  addonsHomeDir,
  assertSafeAddonId,
  assertSafeVersion,
} from './addon-paths.ts';
import { BuiltinAddonSourceAdapter, moveStagedToPackageDir } from './addon-staging.ts';
import { loadAddonManifest } from './manifest-loader.ts';

interface CachedLockFile {
  path: string;
  mtimeMs: number;
  size: number;
  ino: number;
  lock: AddonLockFile;
}

interface CachedInstalledPackage {
  mtimeMs: number;
  size: number;
  ino: number;
  entry: AddonLockEntry;
  raw: InstalledAddonPackage;
  presented: InstalledAddonPackage;
}

@Injectable()
export class AddonPackageStoreAdapter extends AddonPackageCatalogPort {
  private readonly lock: AddonLock;
  private readonly log: Logger;
  private lockCache: CachedLockFile | null = null;
  private readonly packageCache = new Map<string, CachedInstalledPackage>();
  private builtinPresentationCache: {
    source: InstalledAddonPackage[];
    presented: InstalledAddonPackage[];
  } | null = null;

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly builtins: BuiltinAddonSourceAdapter,
    logger: Logger,
  ) {
    super();
    this.lock = new AddonLock(layout.home());
    this.log = logger.child('addon-package-store');
  }

  override listInstalled(): InstalledAddonPackage[] {
    const packages = [...this.presentedBuiltins()];
    const seen = new Set(packages.map((pkg) => `${pkg.id}@${pkg.version}`));
    for (const entry of this.readLockCached().entries) {
      if (seen.has(`${entry.id}@${entry.version}`)) {
        continue;
      }
      const installed = this.readInstalledCached(entry);
      if (installed) {
        packages.push(installed.presented);
      }
    }
    return packages.sort((a, b) => a.id.localeCompare(b.id));
  }

  override find(id: string, version?: string): InstalledAddonPackage | undefined {
    const builtins = this.presentedBuiltins();
    if (version !== undefined) {
      const builtin = builtins.find((pkg) => pkg.id === id && pkg.version === version);
      if (builtin) {
        return builtin;
      }
      return this.readInstalledCached(this.lockEntry(id, version))?.presented;
    }
    const candidates = [
      ...builtins.filter((pkg) => pkg.id === id),
      ...this.readLockCached()
        .entries.filter((entry) => entry.id === id)
        .map((entry) => this.readInstalledCached(entry)?.presented)
        .filter((installed) => installed !== undefined),
    ].sort((a, b) => b.version.localeCompare(a.version));
    return candidates[0];
  }

  override readLock(): AddonLockFile {
    return { entries: this.readLockCached().entries.map((entry) => ({ ...entry })) };
  }

  override writeLock(lock: AddonLockFile): void {
    this.lock.write(lock);
    this.lockCache = null;
  }

  override removePackage(id: string, version: string): void {
    assertSafeAddonId(id);
    assertSafeVersion(version);
    const dir = addonPackageDir(this.layout.home(), id, version);
    rmSync(dir, { recursive: true, force: true });
    this.lock.remove(id, version);
    this.lockCache = null;
    this.packageCache.delete(dir);
  }

  override install(request: AddonInstallRequest): InstalledAddonPackage {
    const target = moveStagedToPackageDir(this.layout.home(), request.manifest, request.stagingRef);
    this.lock.confirm(
      lockEntryFor({
        id: request.manifest.id,
        version: request.manifest.version,
        digest: request.digest,
        source: request.source,
        trust: request.trust,
        installedAt: new Date().toISOString(),
      }),
    );
    this.lockCache = null;
    this.packageCache.delete(target);
    const installed = this.readInstalledCached(
      this.lockEntry(request.manifest.id, request.manifest.version),
    )?.raw;
    if (!installed) {
      throw new Error(
        `package not found after install: ${request.manifest.id}@${request.manifest.version}`,
      );
    }
    this.log.info(
      { addonId: request.manifest.id, version: request.manifest.version, target },
      'addon package installed',
    );
    return installed;
  }

  ensureHomeDir(): string {
    mkdirSync(addonsHomeDir(this.layout.home()), { recursive: true });
    return addonsHomeDir(this.layout.home());
  }

  override rescanHomeDir(): AddonRescanResult {
    this.builtins.invalidateScanCache();
    this.builtinPresentationCache = null;
    this.lockCache = null;
    this.packageCache.clear();
    const added: AddonRescanAdded[] = [];
    const homeAddOns = addonsHomeDir(this.layout.home());
    if (!existsSync(homeAddOns)) {
      return { added };
    }
    const known = new Set(
      this.readLockCached().entries.map((entry) => `${entry.id}@${entry.version}`),
    );
    for (const idDir of readdirSync(homeAddOns, { withFileTypes: true })) {
      if (!idDir.isDirectory() || idDir.name.startsWith('.')) {
        continue;
      }
      this.registerManualPackage(join(homeAddOns, idDir.name), idDir.name, known, added);
    }
    if (added.length > 0) {
      this.lockCache = null;
      this.log.info({ added }, 'manual packages registered from home add-ons directory');
    }
    return { added };
  }

  private registerManualPackage(
    versionsRoot: string,
    id: string,
    known: Set<string>,
    added: AddonRescanAdded[],
  ): void {
    for (const verDir of readdirSync(versionsRoot, { withFileTypes: true })) {
      if (!verDir.isDirectory()) {
        continue;
      }
      const version = verDir.name;
      try {
        assertSafeAddonId(id);
        assertSafeVersion(version);
      } catch {
        return;
      }
      const root = join(versionsRoot, version);
      const loaded = loadAddonManifest(root);
      if (!loaded.manifest || loaded.manifest.id !== id || loaded.manifest.version !== version) {
        continue;
      }
      if (
        known.has(`${id}@${version}`) ||
        this.builtins.scanPackages().some((pkg) => pkg.id === id)
      ) {
        continue;
      }
      this.lock.confirm(
        lockEntryFor({
          id,
          version,
          digest: computeAddonDigest(root),
          source: 'manual',
          trust: 'local',
          installedAt: new Date().toISOString(),
        }),
      );
      known.add(`${id}@${version}`);
      added.push({ id, version });
    }
  }

  private presentedBuiltins(): InstalledAddonPackage[] {
    const source = this.builtins.scanPackages();
    if (this.builtinPresentationCache?.source === source) {
      return this.builtinPresentationCache.presented;
    }
    const presented = source.map(withAddonPresentation);
    this.builtinPresentationCache = { source, presented };
    return presented;
  }

  private readLockCached(): AddonLockFile {
    const path = addonLockPath(this.layout.home());
    const stat = statOrNull(path);
    if (stat === null) {
      this.lockCache = null;
      return { entries: [] };
    }
    if (
      this.lockCache !== null &&
      this.lockCache.path === path &&
      this.lockCache.mtimeMs === stat.mtimeMs &&
      this.lockCache.size === stat.size &&
      this.lockCache.ino === stat.ino
    ) {
      return this.lockCache.lock;
    }
    const lock = this.lock.read();
    this.lockCache = {
      path,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      ino: stat.ino,
      lock,
    };
    return lock;
  }

  private lockEntry(id: string, version?: string): AddonLockEntry | undefined {
    return this.readLockCached().entries.find((entry) =>
      version === undefined ? entry.id === id : entry.id === id && entry.version === version,
    );
  }

  private readInstalledCached(
    entry: AddonLockEntry | undefined,
  ): CachedInstalledPackage | undefined {
    if (!entry) {
      return undefined;
    }
    const root = addonPackageDir(this.layout.home(), entry.id, entry.version);
    const manifestStat = statOrNull(join(root, 'addon.json'));
    if (manifestStat !== null) {
      const cached = this.packageCache.get(root);
      if (cached !== undefined && matchesCachedPackage(cached, manifestStat, entry)) {
        return cached;
      }
    } else if (!existsSync(root)) {
      this.packageCache.delete(root);
      this.log.warn(
        { addonId: entry.id, version: entry.version },
        'lock entry without package dir',
      );
      return undefined;
    }
    const loaded = loadAddonManifest(root);
    if (!loaded.manifest) {
      this.packageCache.delete(root);
      this.log.warn(
        { addonId: entry.id, version: entry.version, violations: loaded.violations },
        'installed package manifest invalid',
      );
      return undefined;
    }
    const raw: InstalledAddonPackage = {
      id: entry.id,
      version: entry.version,
      digest: entry.digest,
      source: entry.source,
      trust: entry.trust,
      root,
      manifest: loaded.manifest,
      installedAt: entry.installedAt,
    };
    const next: CachedInstalledPackage = {
      mtimeMs: manifestStat?.mtimeMs ?? 0,
      size: manifestStat?.size ?? 0,
      ino: manifestStat?.ino ?? 0,
      entry,
      raw,
      presented: withAddonPresentation(raw),
    };
    if (manifestStat !== null) {
      this.packageCache.set(root, next);
    }
    return next;
  }
}

function statOrNull(path: string): Stats | null {
  try {
    return statSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function matchesCachedPackage(
  cached: CachedInstalledPackage,
  stat: Stats,
  entry: AddonLockEntry,
): boolean {
  return (
    cached.mtimeMs === stat.mtimeMs &&
    cached.size === stat.size &&
    cached.ino === stat.ino &&
    cached.entry.digest === entry.digest &&
    cached.entry.source === entry.source &&
    cached.entry.trust === entry.trust &&
    cached.entry.installedAt === entry.installedAt
  );
}

/** Attaches the resolved-for-display artifacts (icon, color, notes) to a package. */
function withAddonPresentation(pkg: InstalledAddonPackage): InstalledAddonPackage {
  return { ...pkg, ...addonBranding(pkg), ...addonNotes(pkg) };
}
