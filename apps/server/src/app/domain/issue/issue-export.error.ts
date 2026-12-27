import { DomainException } from '@harnesys/brix';

export class IssueExportValidationException extends DomainException {
  constructor(message: string) {
    super('ISSUE_EXPORT_VALIDATION', message, undefined, 400);
  }
}
