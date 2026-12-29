import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { confirmTwoFactor, disableTwoFactor, setupTwoFactor } from '@/shared/api/account-security';
import {
  currentUserQuery,
  currentUserQueryRootKey,
  useCurrentUserQuery,
} from '@/shared/api/sessions';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { SettingsField, SettingsSave } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import { TotpQr } from './totp-qr';

export function TwoFactorSection() {
  const queryClient = useQueryClient();
  const user = useCurrentUserQuery();
  const enabled = user.data?.twoFactorEnabled === true;
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: currentUserQueryRootKey() });
    await queryClient.fetchQuery(currentUserQuery());
  };

  const start = useMutation({
    mutationFn: () => setupTwoFactor(password),
    onSuccess: (result) => {
      setSetup(result);
      setCode('');
      toast.add({ title: 'Scan the QR code', description: 'Then enter the 6-digit code.' });
    },
    onError: (err: Error) => {
      toast.add({ title: 'Could not start setup', description: err.message });
    },
  });

  const confirm = useMutation({
    mutationFn: () => confirmTwoFactor(code),
    onSuccess: async (result) => {
      setBackupCodes(result.backupCodes);
      setSetup(null);
      setPassword('');
      setCode('');
      await refresh();
      toast.add({
        title: 'Two-factor authentication enabled',
        description: 'Save the backup codes. They are shown once.',
      });
    },
    onError: (err: Error) => {
      toast.add({ title: 'Code was not accepted', description: err.message });
    },
  });

  const disable = useMutation({
    mutationFn: () => disableTwoFactor(password, code),
    onSuccess: async () => {
      setPassword('');
      setCode('');
      setBackupCodes(null);
      await refresh();
      toast.add({ title: 'Two-factor authentication disabled' });
    },
    onError: (err: Error) => {
      toast.add({ title: 'Could not disable two-factor authentication', description: err.message });
    },
  });

  return (
    <section className="flex min-w-0 flex-col gap-2" data-testid="account-two-factor">
      <div className="flex flex-col gap-1 border-t pt-4">
        <h2 className="font-medium text-sm">Two-factor authentication</h2>
        <p className="text-muted-foreground text-sm">
          After the password, sign-in also asks for a code from an authenticator app. Backup codes
          work once each.
        </p>
      </div>
      {enabled ? (
        <>
          <p className="text-sm">Two-factor authentication is on.</p>
          <SettingsField label="Current password" htmlFor="account-2fa-password">
            <Input
              id="account-2fa-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              data-testid="account-2fa-password"
            />
          </SettingsField>
          <SettingsField label="Authenticator or backup code" htmlFor="account-2fa-disable-code">
            <Input
              id="account-2fa-disable-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              data-testid="account-2fa-disable-code"
            />
          </SettingsField>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={disable.isPending || password.length === 0 || code.trim().length < 6}
              onClick={() => disable.mutate()}
              data-testid="account-2fa-disable"
            >
              {disable.isPending ? 'Disabling...' : 'Disable two-factor authentication'}
            </Button>
          </div>
        </>
      ) : (
        <>
          <SettingsField label="Current password" htmlFor="account-2fa-setup-password">
            <Input
              id="account-2fa-setup-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              data-testid="account-2fa-setup-password"
            />
          </SettingsField>
          <div className="flex justify-end">
            <SettingsSave
              dirty={password.length > 0}
              pending={start.isPending}
              invalid={password.length === 0}
              saveLabel="Generate QR code"
              pendingLabel="Generating..."
              onSave={() => start.mutate()}
              onDiscard={() => {
                setPassword('');
                setSetup(null);
              }}
              testId="account-2fa-setup"
            />
          </div>
          {setup ? (
            <div className="flex flex-col gap-3" data-testid="account-2fa-qr">
              <TotpQr value={setup.otpauthUrl} />
              <p className="text-muted-foreground text-sm">
                If you cannot scan, enter this secret in the authenticator app.
              </p>
              <code className="break-all font-mono text-xs" data-testid="account-2fa-secret">
                {setup.secret}
              </code>
              <SettingsField label="Verification code" htmlFor="account-2fa-code">
                <Input
                  id="account-2fa-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  data-testid="account-2fa-code"
                />
              </SettingsField>
              <div className="flex justify-end">
                <Button
                  type="button"
                  disabled={confirm.isPending || code.trim().length < 6}
                  onClick={() => confirm.mutate()}
                  data-testid="account-2fa-confirm"
                >
                  {confirm.isPending ? 'Checking...' : 'Enable two-factor authentication'}
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
      {backupCodes ? (
        <div className="flex flex-col gap-2" data-testid="account-2fa-backup">
          <p className="text-sm">Save these backup codes. Each code works once.</p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
            {backupCodes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
