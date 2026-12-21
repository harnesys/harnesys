import type { GateDefinition } from './gate-types.ts';

export class GateUsageError extends Error {}

export const splitSelectors = (values: readonly string[]): string[] =>
  values
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

const globToRegExp = (pattern: string): RegExp => {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const regex = escaped.replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${regex}$`);
};

export const matchesSelector = (gate: GateDefinition, selector: string): boolean => {
  if (selector === gate.id || selector === gate.group) {
    return true;
  }
  if (selector.includes('*') || selector.includes('?')) {
    const pattern = globToRegExp(selector);
    return pattern.test(gate.id) || pattern.test(gate.group);
  }
  return false;
};

export interface SelectionOptions {
  readonly only: readonly string[];
  readonly skip: readonly string[];
  readonly includeOptional: boolean;
}

export interface GateSelection {
  readonly selected: readonly GateDefinition[];
  readonly skippedBySelector: readonly GateDefinition[];
}

const validateSelectors = (
  gates: readonly GateDefinition[],
  selectors: readonly string[],
  option: string,
): void => {
  for (const selector of selectors) {
    if (!gates.some((gate) => matchesSelector(gate, selector))) {
      throw new GateUsageError(
        `${option} selector "${selector}" matched no gates (run "bun run gates list" to see ids and groups)`,
      );
    }
  }
};

export const resolveSelection = (
  gates: readonly GateDefinition[],
  options: SelectionOptions,
): GateSelection => {
  const only = splitSelectors(options.only);
  const skip = splitSelectors(options.skip);
  validateSelectors(gates, only, '--only');
  validateSelectors(gates, skip, '--skip');

  let base: GateDefinition[];
  if (only.length > 0) {
    base = gates.filter((gate) => only.some((selector) => matchesSelector(gate, selector)));
  } else {
    base = gates.filter((gate) => options.includeOptional || !gate.optional);
  }

  const skippedBySelector = base.filter((gate) =>
    skip.some((selector) => matchesSelector(gate, selector)),
  );
  const skippedIds = new Set(skippedBySelector.map((gate) => gate.id));
  const selected = base.filter((gate) => !skippedIds.has(gate.id));
  return { selected, skippedBySelector };
};
