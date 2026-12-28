import type { HarnessDriver } from './driver.ts';

export const HARNESS_REGISTRY = Symbol('HarnessRegistry');

export class HarnessRegistry {
  private readonly drivers = new Map<string, HarnessDriver>();

  constructor(drivers: readonly HarnessDriver[] = []) {
    for (const driver of drivers) {
      this.register(driver);
    }
  }

  register(driver: HarnessDriver): void {
    if (this.drivers.has(driver.id)) {
      throw new Error(`harness driver "${driver.id}" registered twice`);
    }
    this.drivers.set(driver.id, driver);
  }

  get(id: string): HarnessDriver | undefined {
    return this.drivers.get(id);
  }

  list(): HarnessDriver[] {
    return [...this.drivers.values()];
  }
}
