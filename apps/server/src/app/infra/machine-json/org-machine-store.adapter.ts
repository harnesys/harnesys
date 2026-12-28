import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { Injectable } from '@harnesys/brix';
import {
  type MachineOrgEntry,
  type OrgMachineFile,
  OrgMachineFileSchema,
} from '@harnesys/contracts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

const FILE_MODE = 0o600;

interface CachedOrgMachineFile {
  path: string;
  mtimeMs: number;
  size: number;
  ino: number;
  file: OrgMachineFile;
}

const activeWritePaths = new Set<string>();
const deferredWrites = new Map<string, Array<() => void>>();

function serializeWrite(path: string, mutation: () => void): void {
  if (activeWritePaths.has(path)) {
    let pending = deferredWrites.get(path);
    if (pending === undefined) {
      pending = [];
      deferredWrites.set(path, pending);
    }
    pending.push(mutation);
    return;
  }
  activeWritePaths.add(path);
  try {
    mutation();
    for (;;) {
      const pending = deferredWrites.get(path);
      if (pending === undefined || pending.length === 0) {
        deferredWrites.delete(path);
        break;
      }
      const next = pending.shift();
      next?.();
    }
  } finally {
    activeWritePaths.delete(path);
    if ((deferredWrites.get(path)?.length ?? 0) === 0) {
      deferredWrites.delete(path);
    }
  }
}

function emptyFile(): OrgMachineFile {
  return { version: 1, orgs: [], activeOrgId: null };
}

function cloneFile(file: OrgMachineFile): OrgMachineFile {
  return {
    version: file.version,
    activeOrgId: file.activeOrgId,
    orgs: file.orgs.map((entry) => ({ ...entry })),
  };
}

@Injectable()
export class OrgMachineStoreAdapter extends OrgMachineStore {
  private cache: CachedOrgMachineFile | null = null;

  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  list(): MachineOrgEntry[] {
    return this.read().orgs;
  }

  upsert(entry: MachineOrgEntry): void {
    this.mutate((file) => {
      const index = file.orgs.findIndex((row) => row.orgId === entry.orgId);
      if (index === -1) {
        file.orgs.push({ ...entry });
      } else {
        file.orgs[index] = { ...entry };
      }
    });
  }

  remove(orgId: string): void {
    this.mutate((file) => {
      file.orgs = file.orgs.filter((row) => row.orgId !== orgId);
      if (file.activeOrgId === orgId) {
        file.activeOrgId = file.orgs[0]?.orgId ?? null;
      }
    });
  }

  getActive(): string | null {
    return this.read().activeOrgId;
  }

  setActive(orgId: string | null): void {
    this.mutate((file) => {
      file.activeOrgId = orgId;
    });
  }

  get(orgId: string): MachineOrgEntry | undefined {
    return this.read().orgs.find((row) => row.orgId === orgId);
  }

  private mutate(fn: (file: OrgMachineFile) => void): void {
    const path = this.layout.machinePath();
    serializeWrite(path, () => {
      const file = this.read();
      fn(file);
      this.write(file);
    });
  }

  private read(): OrgMachineFile {
    const path = this.layout.machinePath();
    let stat: ReturnType<typeof statSync>;
    try {
      stat = statSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.cache = null;
        return emptyFile();
      }
      throw error;
    }
    if (
      this.cache !== null &&
      this.cache.path === path &&
      this.cache.mtimeMs === stat.mtimeMs &&
      this.cache.size === stat.size &&
      this.cache.ino === stat.ino
    ) {
      return cloneFile(this.cache.file);
    }
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const file = OrgMachineFileSchema.parse(parsed);
    this.cache = {
      path,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      ino: stat.ino,
      file,
    };
    return cloneFile(file);
  }

  private write(file: OrgMachineFile): void {
    this.layout.ensureHome();
    const path = this.layout.machinePath();
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`, { mode: FILE_MODE });
      renameSync(tmp, path);
      chmodSync(path, FILE_MODE);
      const stat = statSync(path);
      this.cache = {
        path,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        ino: stat.ino,
        file: cloneFile(file),
      };
    } catch (error) {
      try {
        rmSync(tmp, { force: true });
      } catch {
        // ignore temp cleanup errors
      }
      this.cache = null;
      throw error;
    }
  }
}
