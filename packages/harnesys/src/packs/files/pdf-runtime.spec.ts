import { describe, expect, test } from 'bun:test';
import * as canvas from '@napi-rs/canvas';
import { preparePdfRuntime } from './pdf-runtime.ts';

describe('preparePdfRuntime', () => {
  test('installs canvas globals and the pdf.js worker once', async () => {
    await preparePdfRuntime();
    await preparePdfRuntime();
    const global = globalThis as Record<string, unknown>;
    expect(global.DOMMatrix).toBe(canvas.DOMMatrix);
    expect(global.ImageData).toBe(canvas.ImageData);
    expect(global.Path2D).toBe(canvas.Path2D);
    expect(global.pdfjsWorker).toBeDefined();
  });
});
