import type { SshTransport } from '@harnesys/contracts';
import type { ResolvedSshTarget, SshTargetResolver } from 'harnesys';
import { HostConnectionException } from '../../../domain/host/host.error.ts';
import {
  type HostConnectionRecord,
  HostConnectionRepositoryPort,
} from '../../../domain/host/host-connection-repository.port.ts';
import { sanitizeSshText } from '../../../domain/host/ssh-error.ts';
import { SshMasterPort } from '../../../domain/host/ssh-master.port.ts';

interface SshTargetResolverDeps {
  orgId: string;
  connections: HostConnectionRepositoryPort;
  master: SshMasterPort;
}

export function sshTargetResolverOf(deps: SshTargetResolverDeps): SshTargetResolver {
  return async (name: string): Promise<ResolvedSshTarget | undefined> => {
    const requested = name.trim();
    const connection = (await deps.connections.list(deps.orgId)).find(
      (candidate) => candidate.name === requested,
    );
    if (connection === undefined) {
      return undefined;
    }
    const transport = connection.transport;
    try {
      const master = await deps.master.ensure(deps.orgId, connection.id);
      return {
        host: transport.host,
        user: transport.username,
        port: transport.port,
        controlPath: master.controlPath,
        name: connection.name,
      };
    } catch (error) {
      throw new Error(registeredHostFailure(connection, transport, error));
    }
  };
}

function registeredHostFailure(
  connection: HostConnectionRecord,
  transport: SshTransport,
  error: unknown,
): string {
  const code = error instanceof HostConnectionException ? ` [${error.code}]` : '';
  const detail = sanitizeSshText(error instanceof Error ? error.message : String(error));
  const target = `${transport.username}@${transport.host}:${transport.port}`;
  return `Harnesys host "${connection.name}" (${target}) could not connect${code}: ${detail} Open Hosts, edit "${connection.name}" to fix its credentials, or trust its host key, then retry.`;
}
