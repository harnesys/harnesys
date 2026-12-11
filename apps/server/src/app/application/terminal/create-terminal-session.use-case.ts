import path from 'node:path';
import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import {
  SourceCapabilityUnavailableException,
  SourceNotFoundException,
} from '../../domain/source/source.error.ts';
import { sourceCapabilities } from '../../domain/source/source-capabilities.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { TerminalCwdInvalidException } from '../../domain/terminal/terminal.error.ts';
import { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import {
  assertAbsoluteRemotePath,
  CreateHostTerminalUseCase,
} from './create-host-terminal.use-case.ts';

const TERMINAL_UNAVAILABLE_REMEDY =
  'Terminals are not available for this source. Open a shell on the host that owns it from the Hosts menu.';

export interface CreateTerminalSessionInput {
  principal: Principal;
  orgId: string;
  projectId: string;
  cwd?: string;
}

@Injectable()
export class CreateTerminalSessionUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly machine: MachineConfigPort,
    private readonly sessions: TerminalSessionsPort,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly hostTerminals: CreateHostTerminalUseCase,
  ) {}

  async execute(input: CreateTerminalSessionInput): Promise<TerminalSessionRecord> {
    if (!authorize(input.principal, 'terminal.open', { orgId: input.orgId })) {
      throw new ForbiddenException('terminal.open capability is required');
    }
    const source = await this.sources.findById(input.orgId, input.projectId);
    if (!source) {
      throw new SourceNotFoundException(input.projectId);
    }
    const localHostId = this.machine.get().id;
    const capabilities = sourceCapabilities(source.distribution, {
      localHostId,
      vcs: source.vcs,
    });
    if (!capabilities.terminal) {
      throw new SourceCapabilityUnavailableException(
        source.id,
        'terminal',
        TERMINAL_UNAVAILABLE_REMEDY,
      );
    }
    if (source.distribution.kind === 'ssh') {
      if (
        (await this.connections.findById(input.orgId, source.distribution.connectionId)) === null
      ) {
        throw new SourceCapabilityUnavailableException(
          source.id,
          'terminal',
          'The SSH connection behind this source is not configured. Open Hosts to reconnect it.',
        );
      }
      return this.hostTerminals.execute({
        principal: input.principal,
        orgId: input.orgId,
        connectionId: source.distribution.connectionId,
        cwd: resolveRemoteSourceCwd(source.distribution.remotePath, input.cwd),
        projectId: input.projectId,
      });
    }
    const root = (
      await this.sourceLocation.resolve({
        orgId: input.orgId,
        sourceId: input.projectId,
        hostId: localHostId,
      })
    ).absoluteRoot;
    const cwd = resolveTerminalCwd(root, input.cwd);
    return this.sessions.create({ projectId: input.projectId, cwd, orgId: input.orgId });
  }
}

function resolveRemoteSourceCwd(remotePath: string, relativeCwd: string | undefined): string {
  if (!relativeCwd || relativeCwd === '.' || relativeCwd === '') {
    return assertAbsoluteRemotePath(remotePath);
  }
  if (relativeCwd.startsWith('/') || relativeCwd.split('/').includes('..')) {
    throw new TerminalCwdInvalidException(relativeCwd, remotePath);
  }
  return assertAbsoluteRemotePath(path.posix.join(remotePath, relativeCwd));
}

export function resolveTerminalCwd(root: string, relativeCwd: string | undefined): string {
  if (!relativeCwd || relativeCwd === '.' || relativeCwd === '') {
    return root;
  }
  const resolved = path.resolve(root, relativeCwd);
  const normalizedRoot = path.resolve(root);
  if (resolved !== normalizedRoot && !resolved.startsWith(normalizedRoot + path.sep)) {
    throw new TerminalCwdInvalidException(relativeCwd, normalizedRoot);
  }
  return resolved;
}
