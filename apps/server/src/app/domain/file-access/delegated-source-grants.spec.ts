import { describe, expect, test } from 'bun:test';
import { delegatedSourceGrants } from './delegated-source-grants.ts';

const parent = {
  sourceIds: ['src-a', 'src-b'],
  sourceLevels: { 'src-b': 'read' as const },
};

describe('delegatedSourceGrants', () => {
  test('an empty child inherits the parent sources with the parent levels', () => {
    const result = delegatedSourceGrants(parent, { sourceIds: [], sourceLevels: {} });
    expect(result).toEqual({
      ok: true,
      sourceIds: ['src-a', 'src-b'],
      sourceLevels: { 'src-a': 'edit', 'src-b': 'read' },
      warnings: [],
    });
  });

  test('clips child-only sources and clamps child levels to the parent', () => {
    const result = delegatedSourceGrants(parent, {
      sourceIds: ['src-a', 'src-z'],
      sourceLevels: { 'src-a': 'read', 'src-z': 'edit' },
    });
    expect(result).toEqual({
      ok: true,
      sourceIds: ['src-a', 'src-b'],
      sourceLevels: { 'src-a': 'read', 'src-b': 'read' },
      warnings: [
        'child source grant "src-z" clipped: the parent run does not share it',
        'child source level grant "src-z" clipped: the parent run does not share it',
      ],
    });
  });

  test('a child edit grant on a parent read-only source stays read-only', () => {
    const result = delegatedSourceGrants(parent, {
      sourceIds: ['src-b'],
      sourceLevels: { 'src-b': 'edit' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.sourceLevels).toEqual({ 'src-a': 'edit', 'src-b': 'read' });
      expect(result.warnings).toContain(
        'child source grant "src-b" clamped: child level edit exceeds parent level read',
      );
    }
  });

  test('a request can narrow ids and levels but cannot exceed the parent', () => {
    const narrowed = delegatedSourceGrants(
      parent,
      { sourceIds: [], sourceLevels: {} },
      { sourceIds: ['src-a'], sourceLevels: { 'src-a': 'read' } },
    );
    expect(narrowed).toMatchObject({
      ok: true,
      sourceIds: ['src-a'],
      sourceLevels: { 'src-a': 'read' },
    });
    expect(
      delegatedSourceGrants(parent, { sourceIds: [], sourceLevels: {} }, { sourceIds: ['src-c'] }),
    ).toEqual({
      ok: false,
      code: 'spawn_sources_denied',
      message: 'requested spawn source "src-c" is not shared with the parent run',
    });
    expect(
      delegatedSourceGrants(
        parent,
        { sourceIds: [], sourceLevels: {} },
        { sourceIds: ['src-b'], sourceLevels: { 'src-b': 'edit' } },
      ),
    ).toEqual({
      ok: false,
      code: 'spawn_source_level_denied',
      message: 'requested spawn source "src-b" level edit exceeds parent level read',
    });
  });
});
