import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_CONTROLLERS } from './api.controllers.ts';

function exportedControllerNames(source: string): string[] {
  return [...source.matchAll(/export class (\w+Controller)\b/g)].flatMap((match) =>
    match[1] ? [match[1]] : [],
  );
}

function registeredControllerNames(): Set<string> {
  return new Set(API_CONTROLLERS.map((controller) => (controller as { name?: string }).name ?? ''));
}

describe('API controller registration', () => {
  test('every REST controller file is registered in API_CONTROLLERS', () => {
    const restDir = join(import.meta.dir, 'rest');
    // Legacy proxy controller that is not part of the mounted API surface.
    const unmounted = new Set(['integration-routes.controller.ts']);
    const registered = registeredControllerNames();
    const missing = readdirSync(restDir)
      .filter((file) => file.endsWith('.controller.ts') && !unmounted.has(file))
      .flatMap((file) =>
        exportedControllerNames(readFileSync(join(restDir, file), 'utf8')).filter(
          (name) => !registered.has(name),
        ),
      );

    expect(missing).toEqual([]);
  });
});
