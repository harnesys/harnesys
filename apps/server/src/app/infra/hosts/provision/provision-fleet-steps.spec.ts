import { describe, expect, test } from 'bun:test';
import type { HostFacts, IssuedInvite } from '@harnesys/contracts';
import { IssueInviteUseCase } from '../../../application/fleet/issue-invite.use-case.ts';
import { PAIR_TOKEN_HEADER } from '../../../application/fleet/pair-bootstrap-token.service.ts';
import type {
  HostJobRunControl,
  HostProvisionInstallerPort,
} from '../../../application/hosts/host-job-runner.ts';
import type { FleetEventsPort } from '../../../domain/fleet/fleet-events.port.ts';
import type { FleetHubPort } from '../../../domain/fleet/fleet-hub.port.ts';
import type { InviteRepository } from '../../../domain/fleet/invite-repository.port.ts';
import type { NodeCommandQueuePort } from '../../../domain/fleet/node-command-queue.port.ts';
import type { NodeRepository } from '../../../domain/fleet/node-repository.port.ts';
import type { HostConnectionRepositoryPort } from '../../../domain/host/host-connection-repository.port.ts';
import type { HostEventsPort } from '../../../domain/host/host-events.port.ts';
import {
  type HostExecInput,
  HostExecPort,
  type HostExecResult,
} from '../../../domain/host/host-exec.port.ts';
import type { ConfigureStep, PairStep } from '../../../domain/host/provision-plan.ts';
import type { SftpPort } from '../../../domain/host/sftp.port.ts';
import type { SshMasterPort } from '../../../domain/host/ssh-master.port.ts';
import type { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import type { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import type { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import type { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import type { SourceRegistryEventsPort } from '../../../domain/source/source-registry-events.port.ts';
import type { ProvisionRunState, ProvisionStepContext } from './provision-context.ts';
import { HostStepError } from './provision-exec.ts';
import { runPair } from './provision-fleet-steps.ts';

class StubExec extends HostExecPort {
  constructor(private readonly impl: (input: HostExecInput) => Promise<HostExecResult>) {
    super();
  }

  override run(
    _orgId: string,
    _connectionId: string,
    input: HostExecInput,
  ): Promise<HostExecResult> {
    return this.impl(input);
  }
}

class StubInvite extends IssueInviteUseCase {
  constructor() {
    super({} as InviteRepository, {} as OrgMachineStore, {} as MachineConfigPort);
  }

  override async execute(): Promise<IssuedInvite> {
    return {
      inviteId: 'invite-1',
      code: 'one-time-invite-code',
      expiresAt: '2026-12-31T00:00:00.000Z',
      relayUrlHint: null,
    };
  }
}

function buildPairContext(execImpl: (input: HostExecInput) => Promise<HostExecResult>): {
  context: ProvisionStepContext;
  logs: string[];
  step: PairStep;
} {
  const logs: string[] = [];
  const configureStep: ConfigureStep = {
    id: 'configure',
    kind: 'configure',
    label: 'Configure',
    warnings: [],
    env: {},
    envFile: '/home/ubuntu/.harnesys/host.env',
    dataHome: '/home/ubuntu/.harnesys',
  };
  const step: PairStep = {
    id: 'pair',
    kind: 'pair',
    label: 'Pair the worker with the relay',
    warnings: [],
    endpoint: 'http://127.0.0.1:47474/api/discovery/pair',
    serverPort: 47474,
    relayUrl: 'https://relay.example.test',
  };
  const control: HostJobRunControl = {
    orgId: '11111111-1111-4111-8111-111111111111',
    hostId: 'host-1',
    jobId: 'job-1',
    steps: () => [],
    setStep: async () => {},
    log: async (line: string) => {
      logs.push(line);
    },
    replaceSteps: async () => {},
  };
  const context: ProvisionStepContext = {
    orgId: '11111111-1111-4111-8111-111111111111',
    hostId: 'host-1',
    connection: { id: 'host-1', name: 'worker-1', nodeId: null },
    facts: { home: '/home/ubuntu' } as HostFacts,
    plan: [configureStep, step],
    control,
    exec: new StubExec(execImpl),
    sftp: {} as SftpPort,
    master: {} as SshMasterPort,
    connections: {} as HostConnectionRepositoryPort,
    hub: {} as FleetHubPort,
    nodes: {} as NodeRepository,
    sources: {} as SourceRegistryPort,
    materializations: {} as SourceMaterializationPort,
    registryEvents: {} as SourceRegistryEventsPort,
    commands: {} as NodeCommandQueuePort,
    events: {} as HostEventsPort,
    fleetEvents: {} as FleetEventsPort,
    invite: new StubInvite(),
    installer: {} as HostProvisionInstallerPort,
  };
  return { context, logs, step };
}

describe('runPair', () => {
  test('reads <dataHome>/run/pair.token over SSH and sends x-harnesys-pair-token without logging it', async () => {
    const commands: HostExecInput[] = [];
    const secretToken = 'super-secret-pair-token-abc123';
    const { context, logs, step } = buildPairContext(async (input) => {
      commands.push(input);
      if (commands.length === 1) {
        return { code: 0, stdout: `${secretToken}\n`, stderr: '' };
      }
      return {
        code: 0,
        stdout: JSON.stringify({ ok: true, nodeId: 'node-42', orgId: context.orgId }),
        stderr: '',
      };
    });
    const state: ProvisionRunState = { nodeId: null };

    await runPair(step, context, state);

    expect(commands).toHaveLength(2);
    expect(commands[0]?.argv).toContain('/home/ubuntu/.harnesys/run/pair.token');
    expect(commands[1]?.argv).toContain(`${PAIR_TOKEN_HEADER}: ${secretToken}`);
    expect(state.nodeId).toBe('node-42');
    expect(logs.join('\n')).not.toContain(secretToken);
  });

  test('fails the pair step when pair.token cannot be read', async () => {
    const { context, step } = buildPairContext(async () => ({
      code: 1,
      stdout: '',
      stderr: 'No such file or directory',
    }));
    const state: ProvisionRunState = { nodeId: null };

    await expect(runPair(step, context, state)).rejects.toBeInstanceOf(HostStepError);
  });
});
