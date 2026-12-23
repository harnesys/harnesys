import { ConflictException, EntityNotFoundException, ValidationException } from '@harnesys/brix';

export class PromptNotFoundException extends EntityNotFoundException {
  constructor(id: string) {
    super(`Prompt not found: ${id}`, { id });
  }
}

export class PromptConflictException extends ConflictException {
  constructor(message: string) {
    super(message);
  }
}

export class PromptValidationException extends ValidationException {
  constructor(message: string) {
    super(message);
  }
}
