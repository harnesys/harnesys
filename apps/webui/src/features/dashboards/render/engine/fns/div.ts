import { numberPair } from './arithmetic.ts';
import type { ExprFn } from './types.ts';

export const div: ExprFn = (args) => {
  const pair = numberPair(args);
  if (pair === null || pair[1] === 0) {
    return null;
  }
  const value = pair[0] / pair[1];
  return Number.isFinite(value) ? value : null;
};
