import {
  ConflictException,
  DomainException,
  EntityNotFoundException,
  ValidationException,
} from '@harnesys/brix';
import type { SshErrorCode } from '@harnesys/contracts';

export class HostNotFoundException extends EntityNotFoundException {
  constructor(connectionId: string) {
    super(`Host not found: ${connectionId}`, { connectionId });
  }
}

export class HostJobNotFoundException extends EntityNotFoundException {
  constructor(jobId: string) {
    super(`Host job not found: ${jobId}`, { jobId });
  }
}

export class HostNameTakenException extends ConflictException {
  constructor(name: string) {
    super(`Host name already taken: ${name}`, { name });
  }
}

export class HostHasSourcesException extends DomainException {
  constructor(connectionId: string, count: number) {
    super(
      'HOST_HAS_SOURCES',
      `Detach ${count} source${count === 1 ? '' : 's'} from this host before removing it.`,
      { connectionId, count },
      409,
    );
  }
}

export class HostUninstallRequiredException extends DomainException {
  constructor(connectionId: string) {
    super(
      'HOST_UNINSTALL_REQUIRED',
      'Uninstall the worker before removing this host.',
      { connectionId },
      409,
    );
  }
}

export class HostConnectionException extends DomainException {
  constructor(
    readonly code: SshErrorCode,
    message: string,
  ) {
    super(code, message, undefined, 409);
  }
}

export class HostDestinationInvalidException extends ValidationException {
  constructor(message: string) {
    super(message);
  }
}
