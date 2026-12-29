import { Module } from '@harnesys/brix';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import { IdentityLinkRepository } from '../../domain/identity/identity-link.port.ts';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { OwnerInitStore } from '../../domain/identity/owner-init-store.port.ts';
import { PasswordHasher } from '../../domain/identity/password-hasher.port.ts';
import { SessionStore } from '../../domain/identity/session-store.port.ts';
import { UserInviteStore } from '../../domain/identity/user-invite-repository.port.ts';
import { LoginAttemptStore, UserRepository } from '../../domain/identity/user-repository.port.ts';
import { UserSecurityStore } from '../../domain/identity/user-security.port.ts';
import { IdentityTransactionStore } from '../persistence/transaction/identity-transaction.store.ts';
import { IdentityAuditAdapter } from './identity-audit.adapter.ts';
import { IdentityLinkAdapter } from './identity-link.adapter.ts';
import { MembershipRepositoryAdapter } from './membership-repository.adapter.ts';
import { OwnerInitStoreAdapter } from './owner-init-store.adapter.ts';
import { PasswordHasherAdapter } from './password-hasher.adapter.ts';
import { SessionStoreAdapter } from './session-repository.adapter.ts';
import { UserInviteRepositoryAdapter } from './user-invite-repository.adapter.ts';
import { LoginAttemptStoreAdapter, UserRepositoryAdapter } from './user-repository.adapter.ts';
import { UserSecurityStoreAdapter } from './user-security.adapter.ts';

@Module({
  global: true,
  providers: [
    { provide: UserRepository, useClass: UserRepositoryAdapter },
    { provide: UserSecurityStore, useClass: UserSecurityStoreAdapter },
    { provide: LoginAttemptStore, useClass: LoginAttemptStoreAdapter },
    { provide: MembershipRepository, useClass: MembershipRepositoryAdapter },
    { provide: SessionStore, useClass: SessionStoreAdapter },
    { provide: UserInviteStore, useClass: UserInviteRepositoryAdapter },
    { provide: IdentityAudit, useClass: IdentityAuditAdapter },
    { provide: IdentityLinkRepository, useClass: IdentityLinkAdapter },
    { provide: PasswordHasher, useClass: PasswordHasherAdapter },
    { provide: IdentityTransactionPort, useClass: IdentityTransactionStore },
    { provide: OwnerInitStore, useClass: OwnerInitStoreAdapter },
  ],
  exports: [
    UserRepository,
    UserSecurityStore,
    LoginAttemptStore,
    MembershipRepository,
    SessionStore,
    UserInviteStore,
    IdentityAudit,
    IdentityLinkRepository,
    PasswordHasher,
    IdentityTransactionPort,
    OwnerInitStore,
  ],
})
export class IdentitySqliteModule {}
