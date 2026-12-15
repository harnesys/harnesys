import { dirname, resolve, sep } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { CreateStaticPreviewBody, PreviewSessionView } from '@harnesys/contracts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import {
  PreviewPathInvalidException,
  PreviewSourceNotLocalException,
} from '../../domain/preview/preview.error.ts';
import { normalizePreviewRelativePath } from '../../domain/preview/preview-path.ts';
import { createPreviewSession } from '../../domain/preview/preview-session.ts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';
import type { PreviewRequestOrigin } from '../../domain/preview/preview-url.port.ts';
import { PreviewUrlPort } from '../../domain/preview/preview-url.port.ts';
import { SourceNotFoundException } from '../../domain/source/source.error.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { toPreviewSessionView } from './preview-session.view.ts';

export interface CreateStaticPreviewRequest {
  orgId: string;
  body: CreateStaticPreviewBody;
  request: PreviewRequestOrigin;
}

@Injectable()
export class CreateStaticPreviewUseCase {
  constructor(
    private readonly registry: PreviewSessionRegistryPort,
    private readonly urlPort: PreviewUrlPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly sources: SourceRegistryPort,
    private readonly machineConfig: MachineConfigPort,
  ) {}

  async execute(request: CreateStaticPreviewRequest): Promise<PreviewSessionView> {
    const hostId = this.machineConfig.get().id;
    const source = await this.sources.findById(request.orgId, request.body.sourceId);
    if (!source) {
      throw new SourceNotFoundException(request.body.sourceId);
    }
    if (source.distribution.kind !== 'host-bound' || source.distribution.hostId !== hostId) {
      throw new PreviewSourceNotLocalException(
        request.body.sourceId,
        hostId,
        source.distribution.kind,
      );
    }
    const normalizedPath = normalizePreviewRelativePath(request.body.path);
    const requestedWorktreeId = request.body.worktreeId?.trim() || null;
    const existing = this.registry.findActiveByDedupe({
      kind: 'static',
      orgId: request.orgId,
      sourceId: request.body.sourceId,
      worktreeId: requestedWorktreeId,
      path: normalizedPath,
    });
    if (existing) {
      return toPreviewSessionView(existing, this.urlPort, request.request);
    }
    const resolved = await this.sourceLocation.resolve({
      orgId: request.orgId,
      sourceId: request.body.sourceId,
      hostId,
      ...(requestedWorktreeId ? { worktreeId: requestedWorktreeId } : {}),
    });
    const session = createPreviewSession({
      orgId: request.orgId,
      kind: 'static',
      name: normalizedPath === '' ? 'Project root' : normalizedPath,
      sourceId: request.body.sourceId,
      path: normalizedPath,
      worktreeId: resolved.worktreeId,
      port: null,
      rootPath: resolveStaticRoot(resolved.absoluteRoot, normalizedPath),
    });
    this.registry.save(session);
    return toPreviewSessionView(session, this.urlPort, request.request);
  }
}

function resolveStaticRoot(absoluteRoot: string, normalizedPath: string): string {
  const base = resolve(absoluteRoot);
  if (normalizedPath === '') {
    return base;
  }
  const target = resolve(base, dirname(normalizedPath));
  if (!isWithin(base, target)) {
    throw new PreviewPathInvalidException('Preview path escapes the project root');
  }
  return target;
}

function isWithin(root: string, candidate: string): boolean {
  if (candidate === root) {
    return true;
  }
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return candidate.startsWith(prefix);
}
