import { apiJson } from './client';

export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
}

export interface TwoFactorConfirm {
  backupCodes: string[];
}

export const SCREEN_LOCK_TIMEOUTS = [
  { sec: 60, label: '1 minute' },
  { sec: 300, label: '5 minutes' },
  { sec: 900, label: '15 minutes' },
  { sec: 1800, label: '30 minutes' },
  { sec: 3600, label: '1 hour' },
] as const;

export function setupTwoFactor(password: string): Promise<TwoFactorSetup> {
  return apiJson<TwoFactorSetup>('/api/session/2fa/setup', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export function confirmTwoFactor(code: string): Promise<TwoFactorConfirm> {
  return apiJson<TwoFactorConfirm>('/api/session/2fa/confirm', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export function disableTwoFactor(password: string, code: string): Promise<void> {
  return apiJson<void>('/api/session/2fa/disable', {
    method: 'POST',
    body: JSON.stringify({ password, code }),
  });
}

export function setScreenLock(input: {
  password: string;
  pin: string;
  timeoutSec: number;
}): Promise<{ screenLockTimeoutSec: number }> {
  return apiJson('/api/session/screen-lock', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function clearScreenLock(password: string): Promise<{ screenLockTimeoutSec: null }> {
  return apiJson('/api/session/screen-lock/clear', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export function verifyScreenLock(pin: string): Promise<void> {
  return apiJson<void>('/api/session/screen-lock/verify', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
}
