import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_CONTROLLERS } from './api.controllers.ts';

describe('API controller registration', () => {
  test('every REST controller file is registered in API_CONTROLLERS', () => {
    const restDir = join(import.meta.dir, 'rest');
    // Legacy proxy controller that is not part of the mounted API surface.
    const unmounted = new Set(['integration-routes.controller.ts']);
    const missing: string[] = [];

    for (const file of readdirSync(restDir)) {
      if (!file.endsWith('.controller.ts') || unmounted.has(file)) {
        continue;
      }
      const source = readFileSync(join(restDir, file), 'utf8');
      for (const match of source.matchAll(/export class (\w+Controller)\b/g)) {
        const name = match[1];
        const controller = API_CONTROLLERS.find(
          (candidate) => (candidate as { name?: string }).name === name,
        );
        if (!controller) {
          missing.push(name);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  test('thread archive controller is registered', () => {
    expect(API_CONTROLLERS.some((c) => c.name === 'ThreadArchiveController')).toBe(true);
  });
});
