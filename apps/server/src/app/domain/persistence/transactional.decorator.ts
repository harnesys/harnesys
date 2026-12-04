import { MissingTransactionOrgException } from './transaction.error.ts';
import { orgTransactions } from './transaction-context.ts';

export { exitTransactionScope as exit } from './transaction-context.ts';

export interface TransactionalOptions {
  readonly orgId?: (args: readonly unknown[]) => string | undefined;
  readonly mapError?: (error: unknown) => unknown;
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

function defaultOrgId(args: readonly unknown[]): string | undefined {
  const first = args[0];
  return isOrgScoped(first) ? first.orgId : undefined;
}

function resolveOrgId(
  resolver: ((args: readonly unknown[]) => string | undefined) | undefined,
  args: readonly unknown[],
  useCase: string,
): string {
  const resolved = resolver ? resolver(args) : defaultOrgId(args);
  if (typeof resolved !== 'string' || resolved.length === 0) {
    throw new MissingTransactionOrgException(useCase);
  }
  return resolved;
}

export function Transactional(options?: TransactionalOptions): MethodDecorator {
  return (target, propertyKey, descriptor: PropertyDescriptor) => {
    const original = descriptor.value;
    if (typeof original !== 'function') {
      return;
    }
    const useCase = `${target.constructor?.name ?? 'Unknown'}.${String(propertyKey)}`;
    const resolver = options?.orgId;
    const mapError = options?.mapError;

    const wrapper = function (this: unknown, ...args: unknown[]): unknown {
      const orgId = resolveOrgId(resolver, args, useCase);
      const result = orgTransactions().runInTransaction(
        orgId,
        () => original.apply(this, args),
        useCase,
      );
      if (mapError === undefined) {
        return result;
      }
      return result.catch((error: unknown) => {
        throw mapError(error);
      });
    };

    Object.defineProperty(wrapper, 'name', { value: original.name });
    descriptor.value = wrapper;
  };
}
