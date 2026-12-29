import { appendFile, mkdir, open, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { AddonError } from '@harnesys/sdk';
import { DEFAULT_PATH_BLOCKLIST, isPathBlocked } from 'harnesys';
import { threadFileRootOfPath } from '../../../../application/threads/thread-files-changed.ts';
import type {
  HostCallContext,
  HostMethodLimits,
  HostMethodSpec,
  HostServiceModule,
} from '../../../../domain/addons/host-service.ts';
import { HostFsLayoutPort } from '../../../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../../../domain/machine/machine-config.port.ts';
import { SourcePathRegistryPort } from '../../../../domain/source/source-path-registry.port.ts';
import { kindFromMediaType } from '../../../../domain/thread/attachment.ts';
import { ThreadEventsPort } from '../../../../domain/thread/thread-events.port.ts';
import { serviceMethod } from '../method.ts';
import { type FileChatLink, fileChatLinkOf } from './files-link.ts';
import { canonicalizeTargetPath, fileInfo, isWithinRoot, mediaTypeOf } from './files-path.ts';

const MAX_CHUNK_BYTES = 4 * 1024 * 1024;
const STAT_LIMITS: HostMethodLimits = { timeoutMs: 15_000 };
const READ_LIMITS: HostMethodLimits = {
  timeoutMs: 15_000,
  maxResultKb: 6_144,
  rate: { perSec: 50, burst: 100 },
};
const WRITE_LIMITS: HostMethodLimits = { timeoutMs: 30_000, rate: { perSec: 50, burst: 100 } };

interface ResolvedTarget {
  absolute: string;
  echo: string;
}

@Injectable()
export class FilesHostService implements HostServiceModule {
  readonly namespace = 'files';
  readonly methods: readonly HostMethodSpec[];

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly events: ThreadEventsPort,
    private readonly sourcePaths?: SourcePathRegistryPort,
    private readonly machineConfig?: MachineConfigPort,
  ) {
    this.methods = [
      serviceMethod('files.stat', STAT_LIMITS, (ctx, params) => this.stat(ctx, params)),
      serviceMethod('files.locate', STAT_LIMITS, (ctx, params) => this.locate(ctx, params)),
      serviceMethod('files.read', READ_LIMITS, (ctx, params) => this.read(ctx, params)),
      serviceMethod('files.write', WRITE_LIMITS, (ctx, params) => this.write(ctx, params)),
      serviceMethod('files.attach', WRITE_LIMITS, (ctx, params) => this.attach(ctx, params)),
    ];
  }

  private async locate(
    ctx: HostCallContext,
    params: { scope: 'thread' | 'workspace' },
  ): Promise<{ path: string }> {
    if (params.scope === 'thread') {
      if (ctx.threadId === undefined) {
        throw new AddonError('invalid_params', {
          detail: 'thread scope requires a thread context (tool calls inside a thread run only)',
        });
      }
      return { path: this.layout.ensureThreadDir(ctx.orgId, ctx.threadId) };
    }
    return { path: this.layout.ensureOrgWorkspaceSource(ctx.orgId) };
  }

  private async stat(
    ctx: HostCallContext,
    params: { path: string },
  ): Promise<{
    path: string;
    name: string;
    size: number;
    mediaType: string;
    modifiedAt: string;
  }> {
    const target = await this.resolve(ctx, params.path);
    const info = await fileInfo(target.absolute, params.path);
    return {
      path: target.echo,
      name: basename(target.absolute),
      size: info.size,
      mediaType: mediaTypeOf(target.absolute),
      modifiedAt: info.mtime.toISOString(),
    };
  }

  private async read(
    ctx: HostCallContext,
    params: { path: string; offset?: number; length?: number; encoding?: 'utf8' | 'base64' },
  ): Promise<{
    data: string;
    eof: boolean;
    size: number;
    mediaType: string;
    encoding: 'utf8' | 'base64';
  }> {
    const target = await this.resolve(ctx, params.path);
    const info = await fileInfo(target.absolute, params.path);
    const encoding = params.encoding ?? 'base64';
    const offset = Math.min(params.offset ?? 0, info.size);
    const requested = Math.min(params.length ?? MAX_CHUNK_BYTES, MAX_CHUNK_BYTES);
    const length = Math.max(0, Math.min(requested, info.size - offset));
    const handle = await open(target.absolute, 'r');
    try {
      const buffer = Buffer.alloc(length);
      const result = await handle.read(buffer, 0, length, offset);
      const data = result.bytesRead === length ? buffer : buffer.subarray(0, result.bytesRead);
      return {
        data: data.toString(encoding),
        eof: offset + result.bytesRead >= info.size,
        size: info.size,
        mediaType: mediaTypeOf(target.absolute),
        encoding,
      };
    } finally {
      await handle.close();
    }
  }

  private async write(
    ctx: HostCallContext,
    params: { path: string; data: string; append?: boolean; encoding?: 'utf8' | 'base64' },
  ): Promise<{ path: string; size: number }> {
    const target = await this.resolve(ctx, params.path);
    const encoding = params.encoding ?? 'base64';
    const bytes = Buffer.from(params.data, encoding);
    if (bytes.byteLength > MAX_CHUNK_BYTES) {
      throw new AddonError('invalid_params', {
        detail: `write chunk exceeds ${MAX_CHUNK_BYTES} bytes`,
      });
    }
    await mkdir(dirname(target.absolute), { recursive: true, mode: 0o700 });
    if (params.append === true) {
      await appendFile(target.absolute, bytes);
    } else {
      await writeFile(target.absolute, bytes);
    }
    const info = await fileInfo(target.absolute, params.path);
    await this.emitThreadFilesChanged(ctx, target.absolute);
    return { path: target.echo, size: info.size };
  }

  private async attach(
    ctx: HostCallContext,
    params: { path: string; name?: string; mediaType?: string },
  ): Promise<{
    path: string;
    name: string;
    mediaType: string;
    kind: 'image' | 'audio' | 'video' | 'file';
    sizeBytes: number;
    link: FileChatLink;
  }> {
    if (ctx.threadId === undefined) {
      throw new AddonError('invalid_params', {
        detail: 'attaching a file requires a thread context',
      });
    }
    if (!isAbsolute(params.path)) {
      throw new AddonError('invalid_params', {
        detail: `path must be an absolute filesystem path, received ${JSON.stringify(params.path)}`,
      });
    }
    const target = await this.resolve(ctx, params.path);
    const info = await fileInfo(target.absolute, params.path);
    const mediaType = params.mediaType ?? mediaTypeOf(target.absolute);
    const sources =
      this.sourcePaths === undefined || this.machineConfig === undefined
        ? []
        : await this.sourcePaths.listPaths(ctx.orgId, this.machineConfig.get().id);
    const threadDir = await canonicalizeTargetPath(this.layout.threadDir(ctx.orgId, ctx.threadId));
    const link = await fileChatLinkOf({
      absolute: target.absolute,
      threadId: ctx.threadId,
      threadDir,
      sources,
    });
    if (link === null) {
      throw new AddonError('invalid_params', {
        detail: `path is outside the thread directory and connected sources, so the chat cannot open it: ${params.path}`,
      });
    }
    return {
      path: target.echo,
      name: params.name ?? basename(target.absolute),
      mediaType,
      kind: kindFromMediaType(mediaType),
      sizeBytes: info.size,
      link,
    };
  }

  private async emitThreadFilesChanged(ctx: HostCallContext, absolute: string): Promise<void> {
    if (ctx.threadId === undefined) {
      return;
    }
    const canonicalThreadDir = await canonicalizeTargetPath(
      this.layout.threadDir(ctx.orgId, ctx.threadId),
    );
    const root = threadFileRootOfPath(absolute, canonicalThreadDir);
    if (root !== null) {
      this.events.emit(ctx.orgId, {
        type: 'files-changed',
        threadId: ctx.threadId,
        roots: [root],
      });
    }
  }

  private async allowedAbsoluteRoots(ctx: HostCallContext): Promise<string[]> {
    const candidates = new Set<string>([this.layout.ensureOrgWorkspaceSource(ctx.orgId)]);
    if (ctx.threadId !== undefined) {
      candidates.add(this.layout.threadDir(ctx.orgId, ctx.threadId));
    }
    if (this.sourcePaths !== undefined && this.machineConfig !== undefined) {
      const hostId = this.machineConfig.get().id;
      const entries = await this.sourcePaths.listPaths(ctx.orgId, hostId);
      for (const entry of entries) {
        if (entry.state === 'ready' && entry.path.trim().length > 0 && isAbsolute(entry.path)) {
          candidates.add(entry.path);
        }
      }
    }
    const canonicalRoots = new Set<string>();
    for (const candidate of candidates) {
      try {
        canonicalRoots.add(await canonicalizeTargetPath(candidate));
      } catch {
        // Ignore roots that cannot be canonicalized.
      }
    }
    return [...canonicalRoots];
  }

  private async resolve(ctx: HostCallContext, rawPath: string): Promise<ResolvedTarget> {
    if (rawPath.includes('\0')) {
      throw new AddonError('invalid_params', { detail: `invalid file path: ${rawPath}` });
    }
    if (isAbsolute(rawPath)) {
      const resolved = resolve(rawPath);
      const canonical = await canonicalizeTargetPath(resolved);
      const allowedRoots = await this.allowedAbsoluteRoots(ctx);
      if (!allowedRoots.some((root) => isWithinRoot(root, canonical))) {
        throw new AddonError('invalid_params', {
          detail: `path is outside allowed org roots: ${rawPath}`,
        });
      }
      if (isPathBlocked(canonical, DEFAULT_PATH_BLOCKLIST)) {
        throw new AddonError('invalid_params', { detail: `path is blocked: ${rawPath}` });
      }
      return { absolute: canonical, echo: resolved };
    }
    const root = this.layout.ensureOrgWorkspaceSource(ctx.orgId);
    const base = await canonicalizeTargetPath(root);
    const canonical = await canonicalizeTargetPath(resolve(base, rawPath));
    if (!isWithinRoot(base, canonical)) {
      throw new AddonError('invalid_params', { detail: `path escapes workspace: ${rawPath}` });
    }
    if (isPathBlocked(canonical, DEFAULT_PATH_BLOCKLIST)) {
      throw new AddonError('invalid_params', { detail: `path is blocked: ${rawPath}` });
    }
    return { absolute: canonical, echo: relative(base, canonical).split(sep).join('/') };
  }
}
