import type { z } from 'zod';

export interface DynamicEventDefinition {
  version: number;
  payload: z.ZodType;
}

export abstract class DynamicEventCatalogPort {
  abstract add(name: string): void;

  abstract remove(name: string): void;

  abstract definition(name: string): DynamicEventDefinition | undefined;
}
