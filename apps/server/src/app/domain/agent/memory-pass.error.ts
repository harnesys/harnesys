import { DomainException } from '@harnesys/brix';

export class MemoryPassAlreadyRunningException extends DomainException {
  constructor(orgId: string) {
    super(
      'MEMORY_PASS_ALREADY_RUNNING',
      'A memory pass is already running — wait for it to finish before starting another',
      { orgId },
      409,
    );
  }
}
