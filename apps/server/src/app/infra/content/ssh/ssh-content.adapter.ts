import type {
  ContentReplaceSourceResult,
  ContentSearchSourceResult,
  ContentStat,
  ContentTreeResult,
} from '@harnesys/contracts';
import {
  type ContentDownload,
  type ContentReadResult,
  type ContentReplaceRequest,
  type ContentSearchOptions,
  type ContentWriteResult,
  OrgContentPort,
} from '../../../domain/content/org-content.port.ts';
import { SftpPort } from '../../../domain/host/sftp.port.ts';
import { SourceCapabilityUnavailableException } from '../../../domain/source/source.error.ts';
import { type ContentEngine, createContentEngine } from '../content-engine.ts';
import { SftpContentFs } from './sftp-content-fs.ts';

interface SshContentMount {
  engine: ContentEngine;
  root: string;
}

export class SshContentAdapter extends OrgContentPort {
  constructor(
    private readonly sftp: SftpPort,
    private readonly orgId: string,
    private readonly connectionId: string,
    private readonly hostName: string,
    private readonly remotePath: string,
  ) {
    super();
  }

  async listTree(
    _orgId: string,
    _sourceId: string,
    relPath: string,
    _worktreeId?: string,
    options?: { includeIgnored?: boolean; depth?: number },
  ): Promise<ContentTreeResult> {
    const { engine, root } = await this.mount();
    return await engine.tree(root, relPath, options);
  }

  async read(
    _orgId: string,
    _sourceId: string,
    relPath: string,
    _worktreeId?: string,
  ): Promise<ContentReadResult> {
    const { engine, root } = await this.mount();
    return await engine.read(root, relPath);
  }

  async write(
    _orgId: string,
    _sourceId: string,
    relPath: string,
    bytes: Uint8Array,
    options?: { ifMatch?: string | null; createOnly?: boolean; worktreeId?: string },
  ): Promise<ContentWriteResult> {
    const { engine, root } = await this.mount();
    return await engine.write(root, relPath, bytes, options?.ifMatch, options?.createOnly);
  }

  async mkdir(
    _orgId: string,
    _sourceId: string,
    relPath: string,
    _worktreeId?: string,
  ): Promise<void> {
    const { engine, root } = await this.mount();
    await engine.mkdir(root, relPath);
  }

  async remove(
    _orgId: string,
    _sourceId: string,
    relPath: string,
    _worktreeId?: string,
  ): Promise<void> {
    const { engine, root } = await this.mount();
    await engine.remove(root, relPath);
  }

  async move(
    _orgId: string,
    _sourceId: string,
    fromRel: string,
    toRel: string,
    _worktreeId?: string,
  ): Promise<void> {
    const { engine, root } = await this.mount();
    await engine.move(root, fromRel, toRel);
  }

  async copy(
    _orgId: string,
    _sourceId: string,
    fromRel: string,
    toRel: string,
    _worktreeId?: string,
  ): Promise<void> {
    const { engine, root } = await this.mount();
    await engine.copy(root, fromRel, toRel);
  }

  importPaths(
    _orgId: string,
    sourceId: string,
    _fromAbs: string,
    _toRel: string,
    _worktreeId?: string,
  ): Promise<void> {
    return Promise.reject(this.filesRemedy(sourceId));
  }

  async stat(
    _orgId: string,
    _sourceId: string,
    relPath: string,
    _worktreeId?: string,
  ): Promise<ContentStat> {
    const { engine, root } = await this.mount();
    return await engine.stat(root, relPath);
  }

  async duplicate(
    _orgId: string,
    _sourceId: string,
    relPath: string,
    _worktreeId?: string,
  ): Promise<ContentStat> {
    const { engine, root } = await this.mount();
    return await engine.duplicate(root, relPath);
  }

  reveal(_orgId: string, sourceId: string, _relPath: string, _worktreeId?: string): Promise<void> {
    return Promise.reject(this.filesRemedy(sourceId));
  }

  async download(
    _orgId: string,
    _sourceId: string,
    relPath: string,
    _worktreeId?: string,
  ): Promise<ContentDownload> {
    const { engine, root } = await this.mount();
    return await engine.download(root, relPath);
  }

  async search(
    _orgId: string,
    sourceId: string,
    query: string,
    options: ContentSearchOptions,
    _worktreeId?: string,
  ): Promise<ContentSearchSourceResult> {
    const { engine, root } = await this.mount();
    return await engine.search(sourceId, root, options.dir ?? '', query, options);
  }

  async replace(
    _orgId: string,
    _sourceId: string,
    request: ContentReplaceRequest,
    _worktreeId?: string,
  ): Promise<ContentReplaceSourceResult> {
    const { engine, root } = await this.mount();
    return await engine.replace(
      root,
      request.options.dir ?? '',
      request.query,
      request.replacement,
      request.options,
    );
  }

  private async mount(): Promise<SshContentMount> {
    const session = await this.sftp.open(this.orgId, this.connectionId);
    const fs = new SftpContentFs(session);
    const root = await fs.realpath(this.remotePath);
    return { engine: createContentEngine(fs), root };
  }

  private filesRemedy(sourceId: string): SourceCapabilityUnavailableException {
    return new SourceCapabilityUnavailableException(
      sourceId,
      'files',
      `This source lives on SSH host ${this.hostName}. Make the host a fleet node to enable it.`,
    );
  }
}
