import { Injectable } from '@harnesys/brix';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';

export interface OwnerStatusResult {
  initialized: boolean;
}

@Injectable()
export class OwnerStatusUseCase {
  constructor(private readonly users: UserRepository) {}

  async execute(): Promise<OwnerStatusResult> {
    return { initialized: (await this.users.count()) > 0 };
  }
}
