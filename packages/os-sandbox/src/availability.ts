import type { SandboxBackend } from '@harnesys/contracts';
import { bwrapAvailable } from './bwrap.ts';
import { seatbeltAvailable } from './seatbelt.ts';

export type OsSandboxMechanism = 'seatbelt' | 'bubblewrap';

export function detectOsSandboxMechanism(
  backend: SandboxBackend = 'auto',
): OsSandboxMechanism | null {
  if (backend === 'seatbelt') {
    return seatbeltAvailable() ? 'seatbelt' : null;
  }
  if (backend === 'bubblewrap') {
    return bwrapAvailable() ? 'bubblewrap' : null;
  }
  if (process.platform === 'darwin') {
    return seatbeltAvailable() ? 'seatbelt' : null;
  }
  if (process.platform === 'linux') {
    return bwrapAvailable() ? 'bubblewrap' : null;
  }
  return null;
}

export function isOsSandboxAvailable(backend: SandboxBackend = 'auto'): boolean {
  return detectOsSandboxMechanism(backend) !== null;
}

export function osSandboxUnavailableMessage(backend: SandboxBackend = 'auto'): string {
  if (backend === 'seatbelt') {
    return 'sandbox_unavailable: sandbox-exec is not available on this host';
  }
  if (backend === 'bubblewrap') {
    return 'sandbox_unavailable: bubblewrap is not available on this host';
  }
  if (process.platform === 'darwin') {
    return 'sandbox_unavailable: sandbox-exec is not available on this Mac';
  }
  if (process.platform === 'linux') {
    return 'sandbox_unavailable: bubblewrap is not available on this host';
  }
  return `sandbox_unavailable: no OS sandbox backend for ${process.platform}`;
}
