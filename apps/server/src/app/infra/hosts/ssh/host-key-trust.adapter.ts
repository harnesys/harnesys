import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { HostKeyEntry } from '@harnesys/contracts';
import { HostConnectionException, HostNotFoundException } from '../../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../../domain/host/host-connection-repository.port.ts';
import { HostKeyTrustPort } from '../../../domain/host/host-key-trust.port.ts';
import { classifySshError, sanitizeSshText } from '../../../domain/host/ssh-error.ts';
import { assertSafeSshHost, assertSafeSshPort } from '../../../domain/host/ssh-input.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { knownHostsContent, parseKeyscanOutput } from './host-key-format.ts';
import { runSshProcess } from './ssh-process.ts';
import { safeRandomName } from './ssh-random.ts';

const KEYSCAN_TIMEOUT_MS = 20_000;
const KEYSCAN_OUTPUT_LIMIT_BYTES = 256 * 1024;
const KEYSCAN_KEY_TYPES = 'ed25519,ecdsa,rsa';

@Injectable()
export class HostKeyTrustAdapter extends HostKeyTrustPort {
  private readonly logger: Logger;

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly connections: HostConnectionRepositoryPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('HostKeyTrust');
  }

  async scan(host: string, port: number): Promise<HostKeyEntry[]> {
    const safeHost = assertSafeSshHost(host);
    const safePort = assertSafeSshPort(port);
    const result = await runSshProcess(
      ['ssh-keyscan', '-T', '5', '-p', String(safePort), '-t', KEYSCAN_KEY_TYPES, safeHost],
      { timeoutMs: KEYSCAN_TIMEOUT_MS, maxOutputBytes: KEYSCAN_OUTPUT_LIMIT_BYTES },
    );
    const keys = parseKeyscanOutput(result.stdout);
    if (keys.length > 0) {
      return keys;
    }
    const classified = result.timedOut ? 'TIMEOUT' : classifySshError(result.stderr, result.code);
    const code = classified === 'UNKNOWN' ? 'UNREACHABLE' : classified;
    const detail = sanitizeSshText(result.stderr.trim());
    this.logger.warn({ host: safeHost, port: safePort, code }, 'ssh-keyscan returned no host keys');
    if (code === 'SSH_BINARY_MISSING') {
      throw new HostConnectionException(
        code,
        'The OpenSSH client (ssh-keyscan) is not installed on this machine. Install it and retry.',
      );
    }
    throw new HostConnectionException(
      code,
      `Host keys for ${safeHost}:${safePort} could not be scanned: ${
        detail === '' ? `exit ${result.code}` : detail
      }`,
    );
  }

  async knownHostsPath(orgId: string, connectionId: string): Promise<string> {
    const connection = await this.connections.findById(orgId, connectionId);
    if (connection === null) {
      throw new HostNotFoundException(connectionId);
    }
    const transport = connection.transport;
    if (connection.hostKeys.length === 0) {
      throw new HostConnectionException(
        'HOST_KEY_UNTRUSTED',
        `The host key for ${transport.host} is not trusted yet. Scan and trust the host key first.`,
      );
    }
    const dir = join(this.layout.ensureRunDir(), 'ssh', 'known_hosts');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    const path = join(dir, connectionId);
    const tmp = `${path}.${safeRandomName()}.tmp`;
    writeFileSync(tmp, knownHostsContent(transport.host, transport.port, connection.hostKeys), {
      mode: 0o600,
    });
    chmodSync(tmp, 0o600);
    renameSync(tmp, path);
    chmodSync(path, 0o600);
    return path;
  }
}
