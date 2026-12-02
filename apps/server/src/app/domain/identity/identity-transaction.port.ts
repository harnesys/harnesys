export abstract class IdentityTransactionPort {
  abstract run<T>(work: () => Promise<T>): Promise<T>;
}
