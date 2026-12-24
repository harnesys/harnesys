import { toNumber } from './values.ts';

export function numberPair(args: readonly unknown[]): [number, number] | null {
  const left = toNumber(args[0]);
  const right = toNumber(args[1]);
  if (left === null || right === null) {
    return null;
  }
  return [left, right];
}
