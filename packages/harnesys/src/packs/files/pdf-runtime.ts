/// <reference path="./pdfjs-worker.d.ts" />
import * as canvas from '@napi-rs/canvas';

let runtimeReady: Promise<void> | undefined;

/**
 * Prepare pdf.js' Node runtime before importing pdf-parse.
 *
 * pdf.js expects a DOM-like environment (`DOMMatrix`, `ImageData`, `Path2D`)
 * and lazily imports `./pdf.worker.mjs` relative to its own bundle URL. In a
 * compiled Bun host neither `node_modules` nor that relative file exists, so
 * we register the real canvas globals and the worker module explicitly.
 * This module is imported lazily from `extract_file_text`, keeping the native
 * canvas dependency out of server startup.
 */
export function preparePdfRuntime(): Promise<void> {
  const global = globalThis as Record<string, unknown>;
  global.DOMMatrix ??= canvas.DOMMatrix;
  global.ImageData ??= canvas.ImageData;
  global.Path2D ??= canvas.Path2D;
  runtimeReady ??= import('pdfjs-dist/legacy/build/pdf.worker.mjs').then(() => undefined);
  return runtimeReady;
}
