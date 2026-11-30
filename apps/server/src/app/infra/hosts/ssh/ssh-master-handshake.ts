import type { SshTransport } from '@harnesys/contracts';
import type { HostKeyTrustPort } from '../../../domain/host/host-key-trust.port.ts';
import type { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import type { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { masterArgs, type SshTunnelSpec } from './ssh-argv.ts';
import { withMaterializedCredentials } from './ssh-credentials.ts';
import { failureFor } from './ssh-failure.ts';
import type { MasterEntry } from './ssh-master-entry.ts';
import { MASTER_TIMEOUT_MS } from './ssh-master-entry.ts';
import { runSshProcess } from './ssh-process.ts';

export interface MasterHandshakeDeps {
  layout: HostFsLayoutPort;
  secrets: SecretStorePort;
  trust: HostKeyTrustPort;
}

export async function runMasterHandshake(
  deps: MasterHandshakeDeps,
  entry: MasterEntry,
  transport: SshTransport,
  tunnel: SshTunnelSpec | undefined,
): Promise<void> {
  const knownHostsPath = await deps.trust.knownHostsPath(entry.orgId, entry.connectionId);
  await withMaterializedCredentials(
    { layout: deps.layout, secrets: deps.secrets },
    entry.orgId,
    transport,
    async (credentials) => {
      const argv = masterArgs({
        controlPath: entry.info.controlPath,
        knownHostsPath,
        destination: entry.destination,
        auth: credentials.auth,
        tunnel,
      });
      const result = await runSshProcess(argv, {
        env: credentials.env,
        timeoutMs: MASTER_TIMEOUT_MS,
      });
      if (result.code !== 0) {
        throw failureFor(transport, result);
      }
    },
  );
}
