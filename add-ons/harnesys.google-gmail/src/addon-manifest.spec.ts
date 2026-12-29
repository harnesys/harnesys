import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAddonManifest, ToolPackDescriptorSchema } from '@harnesys/sdk';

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
