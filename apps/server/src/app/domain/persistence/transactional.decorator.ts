import type { TransactionIsolation } from './org-transaction.port.ts';
import { MissingTransactionOrgException } from './transaction.error.ts';
import { orgTransactions } from './transaction-context.ts';

export { exitTransactionScope as exit } from './transaction-context.ts';

export interface TransactionalOptions {
  readonly isolation?: TransactionIsolation;
  readonly orgId?: (args: readonly unknown[]) => string;
}

function isOrgScoped(value: unknown): value is { readonly orgId: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'orgId' in value &&
    typeof value.orgId === 'string' &&
    value.orgId.length > 0
  );
}

function resolveDefaultOrgId(args: readonly unknown[], useCase: string): string {
  const first = args[0];
  if (isOrgScoped(first)) {
    return first.orgId;
  }
  throw new MissingTransactionOrgException(useCase);
}

export function Transactional(options?: TransactionalOptions): MethodDecorator {
  return (target, propertyKey, descriptor: PropertyDescriptor) => {
    const original = descriptor.value;
    if (typeof original !== 'function') {
      return;
    }
    const useCase = `${target.constructor?.name ?? 'Unknown'}.${String(propertyKey)}`;
    const resolver = options?.orgId;

    const wrapper = function (this: unknown, ...args: unknown[]): Promise<unknown> {
      const orgId = resolver ? resolver(args) : resolveDefaultOrgId(args, useCase);
      return orgTransactions().runInTransaction(orgId, () => original.apply(this, args), {
        isolation: options?.isolation,
      });
    };

    Object.defineProperty(wrapper, 'name', { value: original.name });
    descriptor.value = wrapper;
  };
}
