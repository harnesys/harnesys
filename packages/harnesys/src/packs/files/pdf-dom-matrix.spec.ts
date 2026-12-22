import { describe, expect, test } from 'bun:test';
import { DomMatrixFallback } from './pdf-dom-matrix.ts';

describe('DomMatrixFallback', () => {
  test('defaults to identity and accepts array or object initializers', () => {
    const identity = new DomMatrixFallback();
    expect([identity.a, identity.b, identity.c, identity.d, identity.e, identity.f]).toEqual([
      1, 0, 0, 1, 0, 0,
    ]);

    const fromArray = new DomMatrixFallback([2, 0, 0, 3, 4, 5]);
    expect([fromArray.a, fromArray.d, fromArray.e, fromArray.f]).toEqual([2, 3, 4, 5]);

    const fromObject = new DomMatrixFallback({ a: 1, b: 0, c: 0, d: 1, e: 6, f: 7 });
    expect([fromObject.e, fromObject.f]).toEqual([6, 7]);
  });

  test('supports the 2D matrix operations used by pdf.js', () => {
    const translated = new DomMatrixFallback().translateSelf(10, 20);
    expect([translated.e, translated.f]).toEqual([10, 20]);

    const scaled = new DomMatrixFallback().scaleSelf(2, 3);
    expect([scaled.a, scaled.d]).toEqual([2, 3]);

    const multiplied = new DomMatrixFallback([2, 0, 0, 3, 4, 5]).multiplySelf(
      new DomMatrixFallback([1, 0, 0, 1, 10, 20]),
    );
    expect([multiplied.a, multiplied.d, multiplied.e, multiplied.f]).toEqual([2, 3, 24, 65]);

    const inverted = new DomMatrixFallback([2, 0, 0, 3, 4, 5]).invertSelf();
    expect([inverted.a, inverted.d, inverted.e, inverted.f]).toEqual([0.5, 1 / 3, -2, -5 / 3]);
  });
});
