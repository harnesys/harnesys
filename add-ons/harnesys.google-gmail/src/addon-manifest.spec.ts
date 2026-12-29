import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ConfigDescriptorSchema,
  parseAddonManifest,
  ToolPackDescriptorSchema,
} from '@harnesys/sdk';

const manifest = parseAddonManifest(
  JSON.parse(readFileSync(join(import.meta.dir, '..', 'addon.json'), 'utf8')),
);

describe('gmail save_attachment path', () => {
  test('declares fs.write so a relative path resolves against the run working directory', () => {
    const pack = manifest.contributions.find((entry) => entry.family === 'tool-pack');
    const parsed = ToolPackDescriptorSchema.parse(pack?.descriptor);
    const tool = parsed.tools.find((entry) => entry.name === 'save_attachment');
    expect(tool?.operations).toEqual(['fs.write']);
    expect(tool?.pathField).toBe('path');
  });
});

describe('gmail access filter configuration', () => {
  test('declares checklist and tag filters and the labels route they load from', () => {
    const config = manifest.contributions.find((entry) => entry.family === 'config');
    const fields = ConfigDescriptorSchema.parse(config?.descriptor).fields;
    expect(fields.map((field) => field.key)).toEqual(
      expect.arrayContaining([
        'blocked_accounts',
        'blocked_labels',
        'blocked_senders',
        'blocked_terms',
      ]),
    );
    const labels = fields.find((field) => field.key === 'blocked_labels');
    expect(labels?.multi).toBe(true);
    expect(labels?.widget?.kind).toBe('checklist');
    expect(labels?.optionsFrom).toEqual({
      kind: 'addonRoute',
      route: 'labels',
      valueKey: 'value',
      labelKey: 'label',
      groupKey: 'group',
    });
    for (const key of ['blocked_senders', 'blocked_terms']) {
      expect(fields.find((field) => field.key === key)?.widget?.kind).toBe('tags');
    }
    const route = manifest.contributions.find((entry) => entry.family === 'route');
    expect(route?.descriptor).toEqual({
      id: 'labels',
      method: 'GET',
      path: '/labels',
      role: 'member',
    });
  });
});
