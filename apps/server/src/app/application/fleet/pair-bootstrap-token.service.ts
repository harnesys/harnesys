import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable, type ModuleInitHook } from '@harnesys/brix';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

export const PAIR_TOKEN_HEADER = 'x-harnesys-pair-token';

const RUN_DIR = 'run';
const PAIR_TOKEN_FILE = 'pair.token';
const DIR_MODE = 0o700;
const TOKEN_FILE_MODE = 0o600;

function isMissingError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

@Injectable()
export class PairBootstrapTokenService implements ModuleInitHook {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly users: UserRepository,
    private readonly orgs: OrgMachineStore,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.syncOnBoot();
  }

  tokenPath(): string {
    return join(this.layout.home(), RUN_DIR, PAIR_TOKEN_FILE);
  }

  async syncOnBoot(): Promise<string | null> {
    if ((await this.users.count()) === 0 && this.orgs.list().length === 0) {
      return this.ensureToken();
    }
    this.clear();
    return null;
  }

  ensureToken(): string {
    this.layout.ensureHome();
    const dir = join(this.layout.home(), RUN_DIR);
    this.ensurePrivateDir(dir);
    const path = this.tokenPath();
    this.assertNotSymlink(path);
    const token = randomBytes(32).toString('base64url');
    writeFileSync(path, `${token}\n`, { mode: TOKEN_FILE_MODE });
    chmodSync(path, TOKEN_FILE_MODE);
    return token;
  }

  verify(presented: string | null | undefined): boolean {
    if (typeof presented !== 'string') {
      return false;
    }
    const candidate = presented.trim();
    if (candidate.length === 0) {
      return false;
    }
    const stored = this.readStoredToken();
    if (stored === null) {
      return false;
    }
    const expected = Buffer.from(stored, 'utf8');
    const actual = Buffer.from(candidate, 'utf8');
    if (expected.length !== actual.length) {
      return false;
    }
    return timingSafeEqual(expected, actual);
  }

  clear(): void {
    try {
      unlinkSync(this.tokenPath());
    } catch (error) {
      if (!isMissingError(error)) {
        throw error;
      }
    }
  }

  private readStoredToken(): string | null {
    const path = this.tokenPath();
    try {
      const stat = lstatSync(path);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        return null;
      }
      const raw = readFileSync(path, 'utf8').trim();
      return raw.length > 0 ? raw : null;
    } catch (error) {
      if (isMissingError(error)) {
        return null;
      }
      throw error;
    }
  }

  private ensurePrivateDir(dir: string): void {
    try {
      const stat = lstatSync(dir);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error(`refusing to use non-directory pair token dir: ${dir}`);
      }
    } catch (error) {
      if (!isMissingError(error)) {
        throw error;
      }
      mkdirSync(dir, { recursive: true, mode: DIR_MODE });
    }
    chmodSync(dir, DIR_MODE);
  }

  private assertNotSymlink(path: string): void {
    try {
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new Error(`refusing to write pair token to non-file path: ${path}`);
      }
    } catch (error) {
      if (!isMissingError(error)) {
        throw error;
      }
    }
  }
}
