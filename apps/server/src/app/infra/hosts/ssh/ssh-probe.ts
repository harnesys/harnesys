import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HostConnectionException } from '../../../domain/host/host.error.ts';
import type { HostExecResult } from '../../../domain/host/host-exec.port.ts';
import type { SshMasterProbeDraft } from '../../../domain/host/ssh-master.port.ts';
import type { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import type { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { knownHostsContent } from './host-key-format.ts';
import { masterArgs, masterControlArgs, masterScriptArgs, toSshDestination } from './ssh-argv.ts';
import { withMaterializedCredentials } from './ssh-credentials.ts';
import { failureFor, sshTransport } from './ssh-failure.ts';
import { MASTER_TIMEOUT_MS } from './ssh-master-entry.ts';
import { runSshProcess } from './ssh-process.ts';
import { safeRandomName } from './ssh-random.ts';

const PROBE_CONTROL_TIMEOUT_MS = 5_000;

export interface SshProbeDependencies {
  layout: HostFsLayoutPort;
  secrets: SecretStorePort;
  sshDir: string;
}

export async function probeDraft(
  deps: SshProbeDependencies,
  orgId: string,
  draft: SshMasterProbeDraft,
  script: string,
  timeoutMs: number,
): Promise<HostExecResult> {
  const transport = sshTransport(draft.transport);
  if (draft.hostKeys.length === 0) {
    throw new HostConnectionException(
      'HOST_KEY_UNTRUSTED',
      `The host key for ${transport.host} is not trusted yet. Scan and trust the host key first.`,
    );
  }
  const destination = toSshDestination(transport);
  const dir = join(deps.sshDir, `probe-${safeRandomName()}`);
  mkdirSync(dir, { mode: 0o700 });
  const controlPath = join(dir, 'control.sock');
  const knownHostsPath = join(dir, 'known_hosts');
  try {
    writeFileSync(
      knownHostsPath,
      knownHostsContent(transport.host, transport.port, draft.hostKeys),
      { mode: 0o600 },
    );
    chmodSync(knownHostsPath, 0o600);
    await withMaterializedCredentials(
      { layout: deps.layout, secrets: deps.secrets },
      orgId,
      transport,
      async (credentials) => {
        const argv = masterArgs({
          controlPath,
          knownHostsPath,
          destination,
          auth: credentials.auth,
        });
        const started = await runSshProcess(argv, {
          env: credentials.env,
          timeoutMs: MASTER_TIMEOUT_MS,
        });
        if (started.code !== 0) {
          throw failureFor(transport, started);
        }
      },
    );
    const result = await runSshProcess(masterScriptArgs(controlPath, destination), {
      stdin: script,
      timeoutMs,
    });
    return { code: result.code, stdout: result.stdout, stderr: result.stderr };
  } finally {
    await runSshProcess(masterControlArgs(controlPath, destination, 'exit'), {
      timeoutMs: PROBE_CONTROL_TIMEOUT_MS,
    });
    rmSync(dir, { recursive: true, force: true });
  }
}
