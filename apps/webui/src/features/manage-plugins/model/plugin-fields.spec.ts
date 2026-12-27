import { describe, expect, test } from 'bun:test';
import { installPluginFieldsSchema, toInstallPluginRequest } from './plugin-fields';

describe('plugin install fields', () => {
  test('submits the subdirectory field separately from a local path', () => {
    const values = installPluginFieldsSchema.parse({
      source: 'obra/superpowers',
      subdirectory: 'plugins/demo',
      ref: 'main',
    });
    const request = toInstallPluginRequest(values);
    expect(request).toEqual({
      source: 'obra/superpowers',
      subdirectory: 'plugins/demo',
      ref: 'main',
    });
    expect('path' in request).toBe(false);
  });

  test('omits empty optional fields and requires a source', () => {
    expect(
      toInstallPluginRequest(
        installPluginFieldsSchema.parse({
          source: 'obra/superpowers',
          subdirectory: '',
          ref: '',
        }),
      ),
    ).toEqual({ source: 'obra/superpowers' });
    expect(
      installPluginFieldsSchema.safeParse({ source: '  ', subdirectory: '', ref: '' }).success,
    ).toBe(false);
  });
});
