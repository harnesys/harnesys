import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverCommandComponents } from './agents-commands.ts';

describe('discoverCommandComponents', () => {
  const root = mkdtempSync(join(tmpdir(), 'harnesys-command-discovery-'));
  mkdirSync(join(root, 'commands', 'frontend'), { recursive: true });
  writeFileSync(join(root, 'commands', 'review.md'), '---\ndescription: Review\n---\nReview it');
  writeFileSync(
    join(root, 'commands', 'frontend', 'component.md'),
    '---\ndescription: Check component\n---\nCheck component',
  );

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test('recurses into command subdirectories with colon namespaces', () => {
    const result = discoverCommandComponents({ root, pluginName: 'demo' });
    const names = result.components
      .flatMap((component) =>
        component.kind === 'command' && 'name' in component.spec ? [component.spec.name] : [],
      )
      .sort();
    expect(names).toEqual(['frontend:component', 'review']);
    const first = result.components[0];
    expect(first?.kind === 'command' && 'id' in first.spec ? first.spec.id : '').toMatch(/^demo:/);
  });
});
