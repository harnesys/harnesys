import {
  ConflictException,
  EntityNotFoundException,
  HttpException,
  ValidationException,
} from '@harnesys/brix';

export class TerminalSessionNotFoundException extends EntityNotFoundException {
  constructor(sessionId: string) {
    super(`Terminal session not found: ${sessionId}`, { sessionId });
  }
}

export class TerminalNameConflictException extends ConflictException {
  constructor(title: string) {
    super(`Terminal title already in use: ${title}`, { title });
  }
}

export class TerminalCwdInvalidException extends ValidationException {
  constructor(cwd: string, root: string) {
    super(`Terminal cwd must be inside the source root`, { cwd, root });
  }
}

export class TerminalLimitExceededException extends HttpException {
  constructor(message: string, details?: Record<string, unknown>) {
    super(429, 'TERMINAL_LIMIT_EXCEEDED', message, details);
  }
}
