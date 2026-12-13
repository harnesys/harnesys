import { EntityNotFoundException } from '@harnesys/brix';

export class GuardFindingNotFoundException extends EntityNotFoundException {
  constructor(message: string) {
    super(message);
  }
}
