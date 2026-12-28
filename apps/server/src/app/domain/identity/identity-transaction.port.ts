export interface IdentityAdvisoryLock {
  namespace: string;
  key: string;
}

export interface IdentityTransactionOptions {
  advisoryLock?: IdentityAdvisoryLock;
}

export abstract class IdentityTransactionPort {
  abstract run<T>(work: () => Promise<T>, options?: IdentityTransactionOptions): Promise<T>;
}
