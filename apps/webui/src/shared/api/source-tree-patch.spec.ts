import { describe, expect, test } from 'bun:test';
import type { ProjectFileEntry } from '@harnesys/studio-shared';
import { patchSourceTreeEntries } from './source-tree-patch';

const entries: ProjectFileEntry[] = [
  { name: 'src', kind: 'dir', path: 'src' },
  { name: 'old.ts', kind: 'file', path: 'src/old.ts' },
  { name: 'nested', kind: 'dir', path: 'src/nested' },
  { name: 'keep.ts', kind: 'file', path: 'src/nested/keep.ts' },
  { name: 'readme.md', kind: 'file', path: 'readme.md' },
];

describe('patchSourceTreeEntries', () => {
  test('delete removes the subtree and refreshes the parent listing', () => {
    const srcEntry = entries[0] as ProjectFileEntry;
    const readme = entries[4] as ProjectFileEntry;
    const next = patchSourceTreeEntries(
      entries,
      [{ kind: 'delete', path: 'src/old.ts' }],
      new Map([
        [
          'src',
          [
            { name: 'nested', kind: 'dir' as const, path: 'src/nested', pruned: true },
            { name: 'new.ts', kind: 'file' as const, path: 'src/new.ts' },
          ],
        ],
      ]),
    );
    expect(next.map((entry) => entry.path)).toEqual([
      'src',
      'src/nested/keep.ts',
      'readme.md',
      'src/nested',
      'src/new.ts',
    ]);
    expect(next.find((entry) => entry.path === 'src')).toBe(srcEntry);
    expect(next.find((entry) => entry.path === 'readme.md')).toBe(readme);
  });

  test('creating a directory and its child merges both directory listings', () => {
    const nestedKeep = entries[3] as ProjectFileEntry;
    const next = patchSourceTreeEntries(
      entries,
      [
        { kind: 'create', path: 'src/fresh' },
        { kind: 'create', path: 'src/fresh/file.ts' },
      ],
      new Map([
        [
          'src',
          [
            { name: 'old.ts', kind: 'file' as const, path: 'src/old.ts' },
            { name: 'nested', kind: 'dir' as const, path: 'src/nested', pruned: true },
            { name: 'fresh', kind: 'dir' as const, path: 'src/fresh', pruned: true },
          ],
        ],
        ['src/fresh', [{ name: 'file.ts', kind: 'file' as const, path: 'src/fresh/file.ts' }]],
      ]),
    );
    expect(next.map((entry) => entry.path).sort()).toEqual([
      'readme.md',
      'src',
      'src/fresh',
      'src/fresh/file.ts',
      'src/nested',
      'src/nested/keep.ts',
      'src/old.ts',
    ]);
    expect(next.find((entry) => entry.path === 'src/nested/keep.ts')).toBe(nestedKeep);
  });
});
