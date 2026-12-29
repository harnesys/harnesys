import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  clearScreenLock,
  SCREEN_LOCK_TIMEOUTS,
  setScreenLock,
} from '@/shared/api/account-security';
import { requestScreenLock } from '@/shared/api/screen-lock-flag';
import { currentUserQuery, currentUserQueryKey } from '@/shared/api/sessions';
import { shortcutLabel } from '@/shared/config/shortcuts';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Kbd } from '@/shared/ui/kbd';
import { SettingsField } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';

export function ScreenLockSection() {
  const queryClient = useQueryClient();
  const user = useQuery(currentUserQuery());
  const configured = user.data?.screenLockTimeoutSec != null;
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [timeoutSec, setTimeoutSec] = useState<number>(user.data?.screenLockTimeoutSec ?? 300);
  const pinValid = /^\d{4,6}$/.test(pin);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: currentUserQueryKey() });
  };

  const save = useMutation({
    mutationFn: () => setScreenLock({ password, pin, timeoutSec }),
    onSuccess: async () => {
      setPassword('');
      setPin('');
      await refresh();
      toast.add({ title: 'Screen lock saved' });
    },
    onError: (err: Error) => {
      toast.add({ title: 'Could not save screen lock', description: err.message });
    },
  });

  const clear = useMutation({
    mutationFn: () => clearScreenLock(password),
    onSuccess: async () => {
      setPassword('');
      setPin('');
      await refresh();
      toast.add({ title: 'Screen lock removed' });
    },
    onError: (err: Error) => {
      toast.add({ title: 'Could not remove screen lock', description: err.message });
    },
  });

  return (
    <section className="flex min-w-0 flex-col gap-2" data-testid="account-screen-lock">
      <div className="flex flex-col gap-1 border-t pt-4">
        <h2 className="font-medium text-sm">Screen lock</h2>
        <p className="text-muted-foreground text-sm">
          Cover the desk after this browser sits idle. Unlock with a 4–6 digit code. The code is
          checked by the host.
        </p>
      </div>
      {configured ? (
        <p className="text-sm" data-testid="account-screen-lock-status">
          Screen lock is on. Idle timeout is{' '}
          {SCREEN_LOCK_TIMEOUTS.find((item) => item.sec === user.data?.screenLockTimeoutSec)
            ?.label ?? `${user.data?.screenLockTimeoutSec}s`}
          .
        </p>
      ) : null}
      <SettingsField label="Idle timeout" htmlFor="account-screen-lock-timeout">
        <select
          id="account-screen-lock-timeout"
          className="h-8 rounded-md border bg-background px-2 text-sm"
          value={timeoutSec}
          onChange={(event) => setTimeoutSec(Number(event.target.value))}
          data-testid="account-screen-lock-timeout"
        >
          {SCREEN_LOCK_TIMEOUTS.map((item) => (
            <option key={item.sec} value={item.sec}>
              {item.label}
            </option>
          ))}
        </select>
      </SettingsField>
      <SettingsField
        label="Unlock code"
        htmlFor="account-screen-lock-pin"
        error={pin.length > 0 && !pinValid ? 'Use 4 to 6 digits' : null}
      >
        <Input
          id="account-screen-lock-pin"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={pin}
          onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
          data-testid="account-screen-lock-pin"
        />
      </SettingsField>
      <SettingsField label="Current password" htmlFor="account-screen-lock-password">
        <Input
          id="account-screen-lock-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          data-testid="account-screen-lock-password"
        />
      </SettingsField>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {configured ? (
          <Button
            type="button"
            variant="outline"
            className="mr-auto gap-2"
            onClick={() => requestScreenLock()}
            data-testid="account-screen-lock-now"
          >
            Lock now
            <Kbd>{shortcutLabel('screen.lock')}</Kbd>
          </Button>
        ) : null}
        {configured ? (
          <Button
            type="button"
            variant="outline"
            disabled={clear.isPending || password.length === 0}
            onClick={() => clear.mutate()}
            data-testid="account-screen-lock-clear"
          >
            {clear.isPending ? 'Removing...' : 'Remove screen lock'}
          </Button>
        ) : null}
        <Button
          type="button"
          disabled={save.isPending || !pinValid || password.length === 0}
          onClick={() => save.mutate()}
          data-testid="account-screen-lock-save"
        >
          {save.isPending ? 'Saving...' : 'Save screen lock'}
        </Button>
      </div>
    </section>
  );
}
