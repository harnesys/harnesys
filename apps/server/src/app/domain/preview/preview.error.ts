import { DomainException, EntityNotFoundException, ValidationException } from '@harnesys/brix';

export class PreviewSessionNotFoundException extends EntityNotFoundException {
  constructor(id: string) {
    super(`Preview session not found: ${id}`, { id });
  }
}

export class PreviewPathInvalidException extends ValidationException {
  constructor(message: string) {
    super(message);
  }
}

export class PreviewExternalUrlException extends ValidationException {
  constructor(reason: string) {
    super(`Could not open website: ${reason}`);
  }
}

export class PreviewPortReservedException extends DomainException {
  constructor(port: number) {
    super(
      'PREVIEW_PORT_RESERVED',
      `Port ${port} is reserved for the Harnesys server`,
      { port },
      400,
    );
  }
}

export class PreviewSourceNotLocalException extends DomainException {
  constructor(sourceId: string, hostId: string, distributionKind: string) {
    super(
      'PREVIEW_SOURCE_NOT_LOCAL',
      `Preview requires a local source on this host: ${sourceId}`,
      { sourceId, hostId, distributionKind },
      422,
    );
  }
}
