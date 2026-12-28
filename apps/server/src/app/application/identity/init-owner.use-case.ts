import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import { OwnerAlreadyInitializedException } from '../../domain/identity/identity.error.ts';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import { OwnerInitStore } from '../../domain/identity/owner-init-store.port.ts';
import { PasswordHasher } from '../../domain/identity/password-hasher.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { identityAuditRow } from './identity-audit-row.ts';

export interface InitOwnerInput {
  login: string;
  name: string;
  password: string;
  now?: string;
}

export interface InitOwnerResult {
  userId: string;
}

interface InitializedOwnerOutcome {
  kind: 'initialized';
}

interface CreatedOwnerOutcome {
  kind: 'created';
  userId: string;
}

type InitOwnerOutcome = InitializedOwnerOutcome | CreatedOwnerOutcome;

@Injectable()
export class InitOwnerUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly audit: IdentityAudit,
    private readonly ownerInit: OwnerInitStore,
    private readonly transactions: IdentityTransactionPort,
  ) {}

  async execute(input: InitOwnerInput): Promise<InitOwnerResult> {
    const now = input.now ?? new Date().toISOString();
    const outcome = await this.transactions.run(() => this.initialize(input, now));
    if (outcome.kind === 'initialized') {
      throw new OwnerAlreadyInitializedException();
    }
    return { userId: outcome.userId };
  }

  private async initialize(input: InitOwnerInput, now: string): Promise<InitOwnerOutcome> {
    if ((await this.users.count()) > 0) {
      return { kind: 'initialized' };
    }
    const userId = randomUUID();
    if (!(await this.ownerInit.claim(userId))) {
      return { kind: 'initialized' };
    }
    await this.users.insert({
      id: userId,
      login: input.login,
      name: input.name,
      passwordHash: await this.hasher.hash(input.password),
      isHostAdmin: true,
      createdAt: now,
    });
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'anonymous',
        actorId: input.login,
        action: 'owner_init',
        result: 'ok',
        reason: null,
      }),
    );
    return { kind: 'created', userId };
  }
}
