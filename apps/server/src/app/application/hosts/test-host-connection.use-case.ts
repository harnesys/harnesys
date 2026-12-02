import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { HostFacts, HostTestResult, HostTransport, SshTransport } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { HostConnectionException, HostNotFoundException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { HostExecPort } from '../../domain/host/host-exec.port.ts';
import { classifySshError, sanitizeSshText } from '../../domain/host/ssh-error.ts';
import { assertSafeSshDestination } from '../../domain/host/ssh-input.ts';
import { SshMasterPort, type SshMasterProbeDraft } from '../../domain/host/ssh-master.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';

const FACTS_TIMEOUT_MS = 15_000;
const FACTS_DETAIL_LIMIT = 300;

const HOST_FACTS_SCRIPT = [
  `printf 'os=%s\\n' "$(uname -s 2>/dev/null)"`,
  `printf 'arch=%s\\n' "$(uname -m 2>/dev/null)"`,
  `printf 'kernel=%s\\n' "$(uname -r 2>/dev/null)"`,
  `printf 'home=%s\\n' "$HOME"`,
  `printf 'shell=%s\\n' "\${SHELL:-/bin/sh}"`,
  'if [ -r /etc/os-release ]; then',
  '  . /etc/os-release',
  `  printf 'distro_id=%s\\n' "\${ID:-}"`,
  `  printf 'distro_name=%s\\n' "\${PRETTY_NAME:-}"`,
  'fi',
].join('\n');

export interface SavedHostConnectionTest {
  principal: Principal;
  orgId: string;
  connectionId: string;
}

export interface DraftHostConnectionTest {
  principal: Principal;
  orgId: string;
  draft: SshMasterProbeDraft;
}

export type TestHostConnectionInput = SavedHostConnectionTest | DraftHostConnectionTest;

@Injectable()
export class TestHostConnectionUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly events: HostEventsPort,
    private readonly master: SshMasterPort,
    private readonly exec: HostExecPort,
  ) {}

  async execute(input: TestHostConnectionInput): Promise<HostTestResult> {
    if (!authorize(input.principal, 'fleet.manage', { orgId: input.orgId })) {
      throw new ForbiddenException('fleet.manage capability is required');
    }
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (entry.role !== 'relay') {
      throw new NotRelayOrgException(input.orgId);
    }
    if ('draft' in input) {
      return this.probeDraft(input.orgId, input.draft);
    }
    return this.testSaved(input.orgId, input.connectionId);
  }

  private async probeDraft(orgId: string, draft: SshMasterProbeDraft): Promise<HostTestResult> {
    const transport = sshTransport(draft.transport);
    assertSafeSshDestination(transport);
    const result = await this.master.probe(orgId, draft, HOST_FACTS_SCRIPT, FACTS_TIMEOUT_MS);
    const facts = this.readFacts(transport, result.code, result.stderr, result.stdout);
    return { status: { state: 'connected', checkedAt: facts.collectedAt }, facts };
  }

  private async testSaved(orgId: string, connectionId: string): Promise<HostTestResult> {
    const connection = await this.connections.findById(orgId, connectionId);
    if (connection === null) {
      throw new HostNotFoundException(connectionId);
    }
    const transport = sshTransport(connection.transport);
    await this.master.ensure(orgId, connectionId);
    const result = await this.exec.run(orgId, connectionId, {
      script: HOST_FACTS_SCRIPT,
      timeoutMs: FACTS_TIMEOUT_MS,
    });
    let facts: HostFacts;
    try {
      facts = this.readFacts(transport, result.code, result.stderr, result.stdout);
    } catch (error) {
      await this.fail(orgId, connectionId, error, transport);
      throw error;
    }
    const status = { state: 'connected' as const, checkedAt: facts.collectedAt };
    await this.connections.setFacts(orgId, connectionId, facts);
    await this.connections.setStatus(orgId, connectionId, status);
    this.events.emitHostsChanged(orgId);
    return { status, facts };
  }

  private readFacts(
    transport: SshTransport,
    code: number,
    stderr: string,
    stdout: string,
  ): HostFacts {
    if (code !== 0) {
      const classified = classifySshError(stderr, code);
      throw new HostConnectionException(
        classified,
        `The host information command failed on ${transport.host}: ${
          sanitizedDetail(stderr) || `exit ${code}`
        }`,
      );
    }
    const facts = parseHostFacts(stdout, new Date().toISOString());
    if (facts === null) {
      throw new HostConnectionException(
        'UNKNOWN',
        `The host ${transport.host} did not return the expected system information.`,
      );
    }
    return facts;
  }

  private async fail(
    orgId: string,
    connectionId: string,
    error: unknown,
    transport: SshTransport,
  ): Promise<void> {
    const failure =
      error instanceof HostConnectionException
        ? error
        : new HostConnectionException(
            'UNKNOWN',
            `The host information command failed on ${transport.host}.`,
          );
    await this.connections.setStatus(orgId, connectionId, {
      state: 'error',
      code: failure.code,
      message: failure.message,
      checkedAt: new Date().toISOString(),
    });
    this.events.emitHostsChanged(orgId);
  }
}

export function parseHostFacts(stdout: string, collectedAt: string): HostFacts | null {
  const values = new Map<string, string>();
  for (const line of stdout.split('\n')) {
    const separator = line.indexOf('=');
    if (separator <= 0) {
      continue;
    }
    values.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  const os = values.get('os');
  const arch = values.get('arch');
  const home = values.get('home');
  const shell = values.get('shell');
  if (!os || !arch || !home || !shell) {
    return null;
  }
  const distro = values.get('distro_name') || values.get('distro_id');
  const kernel = values.get('kernel');
  return {
    os: os.toLowerCase(),
    arch,
    ...(distro ? { distro } : {}),
    home,
    shell,
    ...(kernel ? { kernel } : {}),
    collectedAt,
  };
}

function sanitizedDetail(text: string): string {
  return sanitizeSshText(text.trim()).slice(0, FACTS_DETAIL_LIMIT);
}

function sshTransport(transport: HostTransport): SshTransport {
  if (transport.kind !== 'ssh') {
    throw new HostConnectionException('UNKNOWN', 'Unsupported host transport.');
  }
  return transport;
}
