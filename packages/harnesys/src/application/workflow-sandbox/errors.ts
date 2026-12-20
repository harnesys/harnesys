import type { SandboxErrorCode, SandboxGuestError, SandboxStage } from './types.ts';

export interface SandboxErrorInit {
  path?: string;
  guestError?: SandboxGuestError;
  details?: Record<string, unknown>;
}

export class SandboxError extends Error {
  readonly code: SandboxErrorCode;
  readonly stage: SandboxStage;
  readonly path?: string;
  readonly guestError?: SandboxGuestError;
  readonly details?: Record<string, unknown>;

  constructor(
    code: SandboxErrorCode,
    stage: SandboxStage,
    message: string,
    init: SandboxErrorInit = {},
  ) {
    super(message);
    this.name = 'SandboxError';
    this.code = code;
    this.stage = stage;
    this.path = init.path;
    this.guestError = init.guestError;
    this.details = init.details;
  }
}

export function isSandboxError(value: unknown): value is SandboxError {
  return value instanceof SandboxError;
}
