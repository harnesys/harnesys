import type { ExternalCliDriver } from './external-cli-driver.ts';

export const EXTERNAL_CLI_REGISTRY = Symbol('ExternalCliRegistry');

export class ExternalCliRegistry {
  constructor(private readonly drivers: readonly ExternalCliDriver[]) {}

  get(id: string): ExternalCliDriver | undefined {
    return this.drivers.find((driver) => driver.id === id);
  }

  list(): ExternalCliDriver[] {
    return [...this.drivers];
  }
}
