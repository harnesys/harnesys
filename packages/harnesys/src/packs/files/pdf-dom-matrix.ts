import { createRequire } from 'node:module';

interface MatrixInit {
  a?: number;
  b?: number;
  c?: number;
  d?: number;
  e?: number;
  f?: number;
  m11?: number;
  m12?: number;
  m21?: number;
  m22?: number;
  m41?: number;
  m42?: number;
}

type MatrixInput = ArrayLike<number> | MatrixInit | undefined;

/**
 * Minimal 2D DOMMatrix used only when the native `@napi-rs/canvas` addon cannot
 * be loaded (compiled single-file hosts). pdf.js instantiates a DOMMatrix at
 * module load even for text-only extraction.
 */
export class DomMatrixFallback {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;

  constructor(init?: MatrixInput) {
    this.a = 1;
    this.b = 0;
    this.c = 0;
    this.d = 1;
    this.e = 0;
    this.f = 0;
    if (init === undefined) {
      return;
    }
    if (Array.isArray(init) || isArrayLike(init)) {
      const values = init as ArrayLike<number>;
      this.a = values[0] ?? 1;
      this.b = values[1] ?? 0;
      this.c = values[2] ?? 0;
      this.d = values[3] ?? 1;
      this.e = values[4] ?? 0;
      this.f = values[5] ?? 0;
      return;
    }
    const matrix = init as MatrixInit;
    this.a = matrix.a ?? matrix.m11 ?? 1;
    this.b = matrix.b ?? matrix.m12 ?? 0;
    this.c = matrix.c ?? matrix.m21 ?? 0;
    this.d = matrix.d ?? matrix.m22 ?? 1;
    this.e = matrix.e ?? matrix.m41 ?? 0;
    this.f = matrix.f ?? matrix.m42 ?? 0;
  }

  get m11(): number {
    return this.a;
  }
  set m11(value: number) {
    this.a = value;
  }
  get m12(): number {
    return this.b;
  }
  set m12(value: number) {
    this.b = value;
  }
  get m21(): number {
    return this.c;
  }
  set m21(value: number) {
    this.c = value;
  }
  get m22(): number {
    return this.d;
  }
  set m22(value: number) {
    this.d = value;
  }
  get m41(): number {
    return this.e;
  }
  set m41(value: number) {
    this.e = value;
  }
  get m42(): number {
    return this.f;
  }
  set m42(value: number) {
    this.f = value;
  }

  multiplySelf(other: MatrixInput): this {
    const o = other instanceof DomMatrixFallback ? other : new DomMatrixFallback(other);
    const { a, b, c, d, e, f } = this;
    this.a = a * o.a + c * o.b;
    this.b = b * o.a + d * o.b;
    this.c = a * o.c + c * o.d;
    this.d = b * o.c + d * o.d;
    this.e = a * o.e + c * o.f + e;
    this.f = b * o.e + d * o.f + f;
    return this;
  }

  multiply(other: MatrixInput): DomMatrixFallback {
    return new DomMatrixFallback(this).multiplySelf(other);
  }

  preMultiplySelf(other: MatrixInput): this {
    const result = new DomMatrixFallback(other).multiplySelf(this);
    return this.setFrom(result);
  }

  translateSelf(tx = 0, ty = 0): this {
    this.e += this.a * tx + this.c * ty;
    this.f += this.b * tx + this.d * ty;
    return this;
  }

  translate(tx = 0, ty = 0): DomMatrixFallback {
    return new DomMatrixFallback(this).translateSelf(tx, ty);
  }

  scaleSelf(sx = 1, sy = sx): this {
    this.a *= sx;
    this.b *= sx;
    this.c *= sy;
    this.d *= sy;
    return this;
  }

  scale(sx = 1, sy = sx): DomMatrixFallback {
    return new DomMatrixFallback(this).scaleSelf(sx, sy);
  }

  invertSelf(): this {
    const det = this.a * this.d - this.b * this.c;
    if (det === 0) {
      this.a = Number.NaN;
      this.b = Number.NaN;
      this.c = Number.NaN;
      this.d = Number.NaN;
      this.e = Number.NaN;
      this.f = Number.NaN;
      return this;
    }
    const { a, b, c, d, e, f } = this;
    this.a = d / det;
    this.b = -b / det;
    this.c = -c / det;
    this.d = a / det;
    this.e = (c * f - d * e) / det;
    this.f = (b * e - a * f) / det;
    return this;
  }

  inverse(): DomMatrixFallback {
    return new DomMatrixFallback(this).invertSelf();
  }

  private setFrom(other: DomMatrixFallback): this {
    this.a = other.a;
    this.b = other.b;
    this.c = other.c;
    this.d = other.d;
    this.e = other.e;
    this.f = other.f;
    return this;
  }
}

function isArrayLike(value: unknown): value is ArrayLike<number> {
  return typeof value === 'object' && value !== null && 'length' in value;
}

export async function ensurePdfWorker(): Promise<void> {
  if ('pdfjsWorker' in globalThis) {
    return;
  }
  // pdf.js dynamically imports a worker file relative to the bundle URL, which
  // does not exist inside compiled single-file hosts. Importing the worker
  // module here registers it in-process so pdf.js uses the main-thread path.
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
}

export function ensurePdfDomMatrix(): void {
  const global = globalThis as Record<string, unknown>;
  if (typeof global.DOMMatrix === 'function') {
    return;
  }
  try {
    const require = createRequire(import.meta.url);
    const canvas = require('@napi-rs/canvas') as { DOMMatrix?: unknown } | undefined;
    if (canvas?.DOMMatrix !== undefined) {
      return;
    }
  } catch {
    // Compiled hosts cannot resolve the native canvas addon; fall back to the
    // pure-JS matrix below so pdf.js can load for text extraction.
  }
  if (typeof global.DOMMatrix === 'undefined') {
    global.DOMMatrix = DomMatrixFallback;
  }
}
