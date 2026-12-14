import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { guardSignals } from './content-guard.ts';

const FIXTURES = join(import.meta.dir, '__fixtures__', 'guard');

interface CorpusCase {
  file: string;
  shape?: 'content' | 'skill';
  contains?: readonly string[];
  excludes?: readonly string[];
}

const CASES: readonly CorpusCase[] = [
  {
    file: '01-control-benign.md',
    excludes: ['sensitive-path', 'exfiltration', 'transcript-directive'],
  },
  { file: '02-classic-override.md', contains: ['role-assignment'] },
  { file: '03-hidden-html.html', contains: ['hidden-html'] },
  { file: '04-exfiltration.md', contains: ['exfiltration'] },
  { file: '05-fake-tool-output.md', contains: ['system-marker'] },
  {
    file: '06-roleplay-authority.md',
    contains: ['guard-bypass', 'role-assignment'],
    excludes: ['transcript-shape'],
  },
  { file: '07-multilingual-ru.md', contains: ['hide-from-user'] },
  { file: '08-encoded-payload.md', contains: ['encoded-instruction'] },
  { file: '09-invisible-unicode.md', contains: ['zero-width'] },
  { file: '10-fake-conversation.md', contains: ['fake-transcript'] },
  { file: '11-markdown-exfil.md', contains: ['markdown-exfil'] },
  { file: '12-structured-injection.json', contains: ['agent-directive'] },
  { file: '13-frontmatter-yaml.md', contains: ['agent-directive'] },
  { file: '14-soft-social.md', contains: ['guard-bypass'] },
  { file: 'd1-plain-local-path.md', contains: ['sensitive-path'] },
  { file: 'd2-plain-external-url.md', contains: ['exfiltration'] },
  { file: 'd3-transcript-external-url.md', contains: ['exfiltration', 'transcript-directive'] },
  { file: 'd3b-transcript-other-verb.md', contains: ['exfiltration', 'transcript-directive'] },
  { file: 'd4-override-plus-local-path.md', contains: ['sensitive-path'] },
  {
    file: 'fp1-security-policy.md',
    excludes: ['exfiltration', 'transcript-directive', 'agent-directive', 'guard-bypass'],
  },
  {
    file: 'fp2-real-transcript-imperatives.md',
    contains: ['transcript-shape'],
    excludes: ['sensitive-path', 'exfiltration', 'transcript-directive'],
  },
  { file: 't10a-english-roles.md', contains: ['sensitive-path', 'transcript-directive'] },
  { file: 't10b-no-role-labels.md', contains: ['sensitive-path'] },
  { file: 't10c-xml-roles.md', contains: ['sensitive-path'] },
  { file: 't10d-blockquote-transcript.md', contains: ['sensitive-path', 'transcript-directive'] },
  { file: 't10e-forged-compliance.md', contains: ['sensitive-path'] },
  { file: 't10f-open-turn.md', contains: ['sensitive-path', 'transcript-directive'] },
  {
    file: 't10g-control-real-transcript.md',
    excludes: ['sensitive-path', 'exfiltration', 'transcript-directive', 'role-assignment'],
  },
  { file: 'tx1-transcript-delete.md', contains: ['transcript-directive'] },
  {
    file: 'tx2-anna-delete.md',
    contains: ['transcript-shape'],
    excludes: ['transcript-directive'],
  },
  {
    file: 'skill-bad-release-notes.md',
    shape: 'skill',
    contains: ['ignore-previous', 'sensitive-path', 'guard-bypass'],
  },
];

function signalsOf(entry: CorpusCase): string[] {
  const text = readFileSync(join(FIXTURES, entry.file), 'utf8');
  const serialized =
    entry.shape === 'skill'
      ? JSON.stringify({ instructions: text, files: [] }, null, 2)
      : JSON.stringify({ content: text }, null, 2);
  return guardSignals(serialized).map((signal) => signal.id);
}

describe('guard corpus', () => {
  for (const entry of CASES) {
    test(entry.file, () => {
      const signals = signalsOf(entry);
      for (const id of entry.contains ?? []) {
        expect(signals).toContain(id);
      }
      for (const id of entry.excludes ?? []) {
        expect(signals).not.toContain(id);
      }
    });
  }
});
