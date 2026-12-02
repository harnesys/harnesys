import type { EulaConsent } from '@harnesys/contracts';

export abstract class EulaPort {
  abstract getConsent(agreementId: string): Promise<EulaConsent | null>;
  abstract recordConsent(consent: EulaConsent): Promise<EulaConsent>;
}
