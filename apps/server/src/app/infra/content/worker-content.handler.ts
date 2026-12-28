import { existsSync, mkdirSync, statSync } from 'node:fs';
import { DomainException, HttpException, Inject, Injectable, Logger } from '@harnesys/brix';
import { MAX_SEARCH_MATCHES, type SourceVcs } from '@harnesys/contracts';
import type { ContentFs } from '../../domain/content/content-fs.ts';
import {
  WORKER_CONTENT_PATH,
  type WorkerHostBrowseRequest,
  type WorkerRequest,
  WorkerRequestSchema,
} from '../../domain/content/worker-content.protocol.ts';
import type { ProxyHttpResult } from '../../domain/fleet/fleet-hub.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { decideSourceVcsUpdate } from '../../domain/source/decide-source-vcs.ts';
import type { VcsProbeRaw } from '../../domain/source/git-vcs.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { type ContentEngine, createContentEngine } from './content-engine.ts';
import { listHostDirectories } from './list-host-directories.ts';
import { LocalContentFs } from './local-content-fs.ts';
import { downloadLocalDirectory, revealContent } from './local-content-ops.ts';
import { resolveRegisteredContentRoot } from './worker-content-containment.ts';
import {
  filterHostDirectoryListing,
  resolveAllowedHostOpPath,
} from './worker-host-op-containment.ts';

const DOMAIN_STATUS: Record<string, number> = {
  ENTITY_NOT_FOUND: 404,
  CONFLICT: 409,
  FORBIDDEN: 403,
  UNAUTHORIZED: 401,
  VALIDATION_ERROR: 400,
  BUSINESS_RULE_VIOLATION: 422,
  SOURCE_HOST_MISMATCH: 422,
  SOURCE_MATERIALIZATION_ABSENT: 404,
  SOURCE_MATERIALIZATION_FAILED: 500,
  SOURCE_PATH_NOT_LOCAL: 400,
  SOURCE_PATH_NOT_FOUND: 404,
  SOURCE_PATH_MISSING: 409,
};

@Injectable()
export class WorkerContentHandler {
  private readonly fs: ContentFs = new LocalContentFs();
  private readonly engine: ContentEngine = createContentEngine(this.fs, {
    zipDirectory: (root, relPath) => downloadLocalDirectory(this.fs, root, relPath),
  });

  constructor(
    private readonly git: GitVcsPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly driver: SourceDriverPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly layout: HostFsLayoutPort,
    @Inject(Logger) private readonly logger?: Logger,
  ) {}

  async handle(orgId: string, rawBody: string | null | undefined): Promise<ProxyHttpResult> {
    const scopedOrgId = orgId.trim();
    if (scopedOrgId.length === 0) {
      return errorResult(403, 'FORBIDDEN', 'organization scope is required');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody ?? '');
    } catch {
      return errorResult(400, 'VALIDATION_ERROR', 'invalid worker content body');
    }
    const body = WorkerRequestSchema.safeParse(parsed);
    if (!body.success) {
      return errorResult(400, 'VALIDATION_ERROR', 'invalid worker content request');
    }
    try {
      const payload = await executeOp(scopedOrgId, body.data, {
        engine: this.engine,
        fs: this.fs,
        git: this.git,
        materializations: this.materializations,
        worktrees: this.worktrees,
        driver: this.driver,
        machineConfig: this.machineConfig,
        layout: this.layout,
      });
      return {
        status: 200,
        body: Buffer.from(JSON.stringify(payload), 'utf8').toString('base64'),
        contentType: 'application/json',
        headers: null,
      };
    } catch (err) {
      return this.mapError(err, scopedOrgId, body.data.op);
    }
  }

  private mapError(err: unknown, orgId: string, op: string): ProxyHttpResult {
    if (err instanceof HttpException) {
      if (err.status >= 500) {
        this.logger?.error(
          { err, orgId, op, statusCode: err.status, errorCode: err.errorCode },
          'Worker content HTTP error',
        );
      }
      return errorResult(err.status, err.errorCode, err.message, err.details);
    }
    if (err instanceof DomainException) {
      const status = err.status ?? DOMAIN_STATUS[err.errorCode] ?? 500;
      if (status >= 500) {
        this.logger?.error(
          { err, orgId, op, statusCode: status, errorCode: err.errorCode },
          'Worker content domain error',
        );
      }
      return errorResult(status, err.errorCode, err.message, err.details);
    }
    this.logger?.error(
      { err, orgId, op, statusCode: 500, errorCode: 'INTERNAL_ERROR' },
      'Unhandled worker content error',
    );
    return errorResult(500, 'INTERNAL_ERROR', 'Internal Server Error');
  }
}

interface ContentOpDeps {
  engine: ContentEngine;
  fs: ContentFs;
  git: GitVcsPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  driver: SourceDriverPort;
  machineConfig: MachineConfigPort;
  layout: HostFsLayoutPort;
}

async function executeOp(orgId: string, req: WorkerRequest, deps: ContentOpDeps): Promise<unknown> {
  if (isHostBrowseRequest(req)) {
    return executeHostOp(orgId, req, deps.git, deps.layout);
  }
  const root = await resolveRegisteredContentRoot(orgId, req, deps);
  switch (req.op) {
    case 'tree':
      return await deps.engine.tree(root, req.relPath, {
        includeIgnored: req.includeIgnored === true,
        ...(req.depth !== undefined ? { depth: req.depth } : {}),
      });
    case 'read': {
      const result = await deps.engine.read(root, req.relPath);
      return {
        bytesBase64: Buffer.from(result.bytes).toString('base64'),
        etag: result.etag,
        size: result.size,
        mtime: result.mtime,
      };
    }
    case 'write': {
      const bytes = Uint8Array.from(Buffer.from(req.bytesBase64 ?? '', 'base64'));
      return await deps.engine.write(root, req.relPath, bytes, req.ifMatch, req.createOnly);
    }
    case 'mkdir':
      await deps.engine.mkdir(root, req.relPath);
      return { ok: true };
    case 'remove':
      await deps.engine.remove(root, req.relPath);
      return { ok: true };
    case 'move':
      await deps.engine.move(root, req.relPath, req.relPathTo ?? '');
      return { ok: true };
    case 'copy':
      await deps.engine.copy(root, req.relPath, req.relPathTo ?? '');
      return { ok: true };
    case 'stat':
      return await deps.engine.stat(root, req.relPath);
    case 'duplicate':
      return await deps.engine.duplicate(root, req.relPath);
    case 'reveal':
      await revealContent(deps.fs, root, req.relPath);
      return { ok: true };
    case 'download': {
      const result = await deps.engine.download(root, req.relPath);
      return {
        name: result.name,
        bytesBase64: Buffer.from(result.bytes).toString('base64'),
      };
    }
    case 'search':
      return await deps.engine.search(req.sourceId, root, req.relPath, req.query ?? '', {
        caseSensitive: req.caseSensitive === true,
        wholeWord: req.wholeWord === true,
        regex: req.regex === true,
        mask: maskList(req.mask),
        limit: req.limit ?? MAX_SEARCH_MATCHES,
      });
    case 'replace':
      return await deps.engine.replace(root, req.relPath, req.query ?? '', req.replacement ?? '', {
        caseSensitive: req.caseSensitive === true,
        wholeWord: req.wholeWord === true,
        regex: req.regex === true,
        mask: maskList(req.mask),
        dryRun: req.dryRun === true,
        ...(req.targets ? { targets: req.targets } : {}),
      });
    default:
      throw new HttpException(400, 'VALIDATION_ERROR', `unknown op`);
  }
}

function maskList(mask: string | undefined): string[] {
  return (mask ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function isHostBrowseRequest(req: WorkerRequest): req is WorkerHostBrowseRequest {
  return req.op === 'list-dirs' || req.op === 'assert-dir' || req.op === 'mkdir-dir';
}

function mkdirHostDir(resolved: string): unknown {
  try {
    mkdirSync(resolved, { recursive: true });
  } catch {
    throw new HttpException(400, 'SOURCE_PATH_INVALID', `cannot create directory: ${resolved}`);
  }
  return { ok: true, absolutePath: resolved };
}

async function executeHostOp(
  orgId: string,
  req: WorkerHostBrowseRequest,
  git: GitVcsPort,
  layout: HostFsLayoutPort,
): Promise<unknown> {
  const resolved = resolveAllowedHostOpPath(orgId, req, layout);
  if (req.op === 'list-dirs') {
    return filterHostDirectoryListing(orgId, listHostDirectories(resolved), layout);
  }
  if (req.op === 'mkdir-dir') {
    return mkdirHostDir(resolved);
  }
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new HttpException(400, 'SOURCE_PATH_INVALID', `path is not a directory: ${resolved}`);
  }
  let probe: VcsProbeRaw | null;
  try {
    probe = await git.probe(resolved);
  } catch {
    probe = null;
  }
  const vcs: SourceVcs | null = probe ? (decideSourceVcsUpdate(null, probe) ?? null) : null;
  return { ok: true, absolutePath: resolved, vcs };
}

function errorResult(
  status: number,
  errorCode: string,
  message: string,
  details?: unknown,
): ProxyHttpResult {
  const payload: Record<string, unknown> = {
    statusCode: status,
    errorCode,
    message,
    path: WORKER_CONTENT_PATH,
    timestamp: new Date().toISOString(),
  };
  if (details !== undefined) {
    payload.details = details;
  }
  return {
    status,
    body: Buffer.from(JSON.stringify(payload), 'utf8').toString('base64'),
    contentType: 'application/json',
    headers: null,
  };
}
