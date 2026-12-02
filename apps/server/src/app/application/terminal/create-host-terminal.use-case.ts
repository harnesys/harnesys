import { ForbiddenException, Injectable, ValidationException } from '@harnesys/brix';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import type { ProcessJobTarget } from 'harnesys';
import { escapeShSingleQuoted } from 'harnesys';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { HostNotFoundException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { SshMasterPort } from '../../domain/host/ssh-master.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';

export interface CreateHostTerminalInput {
  principal: Principal;
  orgId: string;
  connectionId: string;
  cwd?: string;
  purpose?: 'logs';
  projectId?: string;
}

@Injectable()
export class CreateHostTerminalUseCase {
  constructor(
    private readonly connections: HostConnectionRepositoryPort,
    private readonly master: SshMasterPort,
    private readonly sessions: TerminalSessionsPort,
    private readonly layout: HostFsLayoutPort,
    private readonly audit: OrgAudit,
  ) {}

  async execute(input: CreateHostTerminalInput): Promise<TerminalSessionRecord> {
    if (!authorize(input.principal, 'terminal.open', { orgId: input.orgId })) {
      throw new ForbiddenException('terminal.open capability is required');
    }
    const connection = await this.connections.findById(input.orgId, input.connectionId);
    if (connection === null) {
      throw new HostNotFoundException(input.connectionId);
    }
    const master = await this.master.ensure(input.orgId, connection.id);
    const target: ProcessJobTarget = {
      kind: 'ssh',
      host: connection.transport.host,
      user: connection.transport.username,
      port: master.port,
      controlPath: master.controlPath,
    };
    const session = this.sessions.create({
      projectId: input.projectId ?? '',
      orgId: input.orgId,
      cwd: this.layout.home(),
      target,
      command: terminalCommand(input, connection.facts?.os),
      title: connection.name,
      hostId: connection.id,
    });
    await this.audit.append(
      input.orgId,
      orgAuditRow(new Date().toISOString(), {
        actorKind: input.principal.kind,
        actorId: input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
        viaNodeId: null,
        action: 'host.terminal-opened',
        resource: connection.id,
        result: 'ok',
      }),
    );
    return session;
  }
}

export function assertAbsoluteRemotePath(value: string): string {
  if (!value.startsWith('/') || value.split('/').includes('..')) {
    throw new ValidationException(
      'Terminal cwd must be an absolute remote path without ".." segments',
      { cwd: value },
    );
  }
  return value;
}

export function remoteShellCommand(cwd: string): string {
  return `cd ${escapeShSingleQuoted(assertAbsoluteRemotePath(cwd))} && exec "\${SHELL:-/bin/sh}" -l`;
}

function terminalCommand(input: CreateHostTerminalInput, os: string | undefined): string {
  if (input.purpose === 'logs') {
    return serviceLogsCommand(os);
  }
  return input.cwd === undefined ? '' : remoteShellCommand(input.cwd);
}

function serviceLogsCommand(os: string | undefined): string {
  if (os === 'darwin') {
    return 'tail -f "$HOME/.harnesys/logs/host.log"';
  }
  return 'systemctl --user is-active harnesys-host >/dev/null 2>&1 && journalctl --user -fu harnesys-host || journalctl -fu harnesys-host';
}
