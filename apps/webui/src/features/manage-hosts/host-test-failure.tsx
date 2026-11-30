import type { SshErrorCode } from '@harnesys/contracts';
import { Button } from '@/shared/ui/button';
import { SettingsWarnBanner } from '@/shared/ui/settings-kit';

const AUTH_CODES: SshErrorCode[] = [
  'AUTH_FAILED',
  'KEY_INVALID',
  'PASSPHRASE_WRONG',
  'SECRET_MISSING',
];

const KEY_CODES: SshErrorCode[] = ['HOST_KEY_UNTRUSTED', 'HOST_KEY_CHANGED'];

const CODE_HELP: Record<SshErrorCode, string> = {
  AUTH_FAILED: 'Check the username and credentials, then test again.',
  HOST_KEY_UNTRUSTED: 'Compare the fingerprint before trusting it.',
  HOST_KEY_CHANGED: 'The key on the server changed. Compare it with your provider console.',
  UNREACHABLE: 'Check the address, port, firewall, and that SSH is running.',
  TIMEOUT: 'Check the network path or proxy jump, then retry.',
  KEY_INVALID: 'The private key is invalid or the passphrase is missing.',
  PASSPHRASE_WRONG: 'Update the passphrase secret in the Vault.',
  SECRET_MISSING: 'The connection references a Vault secret that no longer exists.',
  SFTP_UNAVAILABLE: 'SSH works, but the host has no SFTP subsystem.',
  SSH_BINARY_MISSING: 'The relay cannot find the ssh binary on this machine.',
  TUNNEL_PORT_BUSY: 'Choose another tunnel port and retry.',
  UNKNOWN: 'Review the connection details and retry.',
};

interface HostTestFailureProps {
  message: string;
  code: SshErrorCode | null;
  onEditCredentials: () => void;
  onOpenVault: () => void;
  onRetry: () => void;
  onRescan: () => void;
}

export function HostTestFailure({
  message,
  code,
  onEditCredentials,
  onOpenVault,
  onRetry,
  onRescan,
}: HostTestFailureProps) {
  const showAuth = code === null || AUTH_CODES.includes(code);
  const showKey = code !== null && KEY_CODES.includes(code);
  const showRetry = !showAuth && !showKey;
  const help = code ? CODE_HELP[code] : 'The connection test did not complete.';

  return (
    <SettingsWarnBanner title="Connection failed" testId="host-test-failure">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <p>{message}</p>
          <p className="text-muted-foreground">{help}</p>
        </div>
        <div className="flex flex-wrap gap-1">
          {showAuth ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={onEditCredentials}>
                Edit credentials
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={onOpenVault}>
                Open Vault
              </Button>
            </>
          ) : null}
          {showKey ? (
            <Button type="button" variant="outline" size="sm" onClick={onRescan}>
              Trust key
            </Button>
          ) : null}
          {showRetry ? (
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              Retry test
            </Button>
          ) : null}
        </div>
      </div>
    </SettingsWarnBanner>
  );
}
