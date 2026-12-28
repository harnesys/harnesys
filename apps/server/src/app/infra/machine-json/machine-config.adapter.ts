import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  type Stats,
  statSync,
  writeFileSync,
} from 'node:fs';
import { hostname } from 'node:os';
import { dirname } from 'node:path';
import { Configuration, Injectable } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { type HostConfig, MachineConfigPort } from '../../domain/machine/machine-config.port.ts';

const FILE_MODE = 0o600;

interface CachedHostConfig {
  path: string;
  mtimeMs: number;
  size: number;
  ino: number;
  listen: string;
  publicOrigin: string | undefined;
  host: HostConfig;
}

@Injectable()
export class MachineConfigAdapter extends MachineConfigPort {
  private memoryDefaults: HostConfig | null = null;
  private cache: CachedHostConfig | null = null;

  constructor(
    private readonly layout: HostFsLayoutPort,
    @Configuration() private readonly appConfig: AppConfig,
  ) {
    super();
  }

  get(): HostConfig {
    const path = this.layout.configPath();
    const stat = statFileOrNull(path);
    if (stat === null) {
      this.cache = null;
      const created = this.defaults();
      this.persist(created);
      return { ...created };
    }
    const listen = this.listen();
    const publicOrigin = this.configuredPublicOrigin();
    if (
      this.cache !== null &&
      this.cache.path === path &&
      this.cache.mtimeMs === stat.mtimeMs &&
      this.cache.size === stat.size &&
      this.cache.ino === stat.ino &&
      this.cache.listen === listen &&
      this.cache.publicOrigin === publicOrigin
    ) {
      return { ...this.cache.host };
    }
    try {
      const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
      const normalized = this.normalize(raw);
      this.cache = {
        path,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        ino: stat.ino,
        listen,
        publicOrigin,
        host: { ...normalized },
      };
      return normalized;
    } catch {
      this.cache = null;
      const created = this.defaults();
      this.persist(created);
      return { ...created };
    }
  }

  set(host: HostConfig): void {
    this.persist(host);
  }

  private defaults(): HostConfig {
    if (this.memoryDefaults) {
      return this.memoryDefaults;
    }
    const host: HostConfig = {
      id: crypto.randomUUID(),
      name: defaultHostName(),
      listen: this.listen(),
      token: crypto.randomUUID(),
    };
    const publicOrigin = this.configuredPublicOrigin();
    if (publicOrigin) {
      host.publicOrigin = publicOrigin;
    }
    this.memoryDefaults = host;
    return this.memoryDefaults;
  }

  private normalize(raw: unknown): HostConfig {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return this.defaults();
    }
    const root = raw as Record<string, unknown>;
    const hostRaw =
      root.host && typeof root.host === 'object' && !Array.isArray(root.host)
        ? (root.host as Record<string, unknown>)
        : root;
    const host: HostConfig = {
      id: readString(hostRaw.id) ?? crypto.randomUUID(),
      name: readString(hostRaw.name) ?? defaultHostName(),
      listen: this.listen(),
      token: readString(hostRaw.token) ?? crypto.randomUUID(),
    };
    const publicOrigin = this.configuredPublicOrigin() ?? readString(hostRaw.publicOrigin);
    if (publicOrigin) {
      host.publicOrigin = publicOrigin;
    }
    this.memoryDefaults = null;
    return host;
  }

  private listen(): string {
    return `127.0.0.1:${this.appConfig.server.port}`;
  }

  private configuredPublicOrigin(): string | undefined {
    const value = this.appConfig.harnesys.publicUrl.trim();
    return value ? value.replace(/\/+$/, '') : undefined;
  }

  private persist(host: HostConfig): void {
    this.layout.ensureHome();
    const path = this.layout.configPath();
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const payload = { host };
    const tmp = `${path}.tmp`;
    try {
      writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { mode: FILE_MODE });
      renameSync(tmp, path);
      chmodSync(path, FILE_MODE);
      const stat = statSync(path);
      const normalized = this.normalize(payload);
      this.cache = {
        path,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        ino: stat.ino,
        listen: this.listen(),
        publicOrigin: this.configuredPublicOrigin(),
        host: { ...normalized },
      };
      this.memoryDefaults = null;
    } catch (error) {
      this.cache = null;
      throw error;
    }
  }
}

function statFileOrNull(path: string): Stats | null {
  try {
    return statSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function defaultHostName(): string {
  try {
    return hostname() || 'Host';
  } catch {
    return 'Host';
  }
}

function readString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}
