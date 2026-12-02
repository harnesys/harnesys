import { DomainException } from '@harnesys/brix';

export class PostgresConfigurationException extends DomainException {
  constructor(message: string) {
    super('POSTGRES_CONFIGURATION_INVALID', message, undefined, 500);
  }
}
