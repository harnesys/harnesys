import { DomainException } from '@harnesys/brix';

export class PushVapidConfigurationException extends DomainException {
  constructor(message: string) {
    super('PUSH_VAPID_CONFIGURATION_INVALID', message, undefined, 500);
  }
}
