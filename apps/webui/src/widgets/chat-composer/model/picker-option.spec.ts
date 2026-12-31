import { describe, expect, test } from 'bun:test';
import type { Prompt } from '@harnesys/contracts';
import { filterPickerOptions, type PickerStrings, pickerEmptyLine } from './picker-option';
import { promptPickerOptions } from './prompt-picker-source';

function prompt(name: string, description: string): Prompt {
  return {
    id: `p-${name}`,
    name,
    description,
    summary: description.slice(0, 20),
    skills: [],
    origin: { kind: 'custom' },
    canEdit: true,
    canDelete: true,
  };
}

const PROMPT_STRINGS: PickerStrings = {
  placeholder: 'Search prompts',
  loading: 'Loading prompts…',
  empty: 'No saved prompts',
  noMatch: (query) => `No prompts match "${query}"`,
};

describe('promptPickerOptions', () => {
  test('keeps the prompt body as the inserted text of every option', () => {
    const prompts = [prompt('Review', 'Review this diff for regressions.')];
    const options = promptPickerOptions(prompts);
    expect(options).toHaveLength(1);
    expect(options[0]?.id).toBe('p-Review');
    expect(options[0]?.title).toBe('Review');
    expect(options[0]?.description).toBe('Review this diff for regressions.');
    expect(options[0]?.prompt.description).toBe('Review this diff for regressions.');
    expect(options[0]?.tags).toEqual([]);
  });

  test('exposes prompt skills as option tags', () => {
    const prompts = [{ ...prompt('Translate', 'Translate it.'), skills: ['review', 'translate'] }];
    const options = promptPickerOptions(prompts);
    expect(options[0]?.tags).toEqual(['review', 'translate']);
    expect(filterPickerOptions('translate', options).map((option) => option.title)).toEqual([
      'Translate',
    ]);
  });
});

describe('filterPickerOptions', () => {
  const options = promptPickerOptions([
    prompt('Review', 'Review this diff for regressions.'),
    prompt('Release notes', 'Draft the release notes from merged issues.'),
    prompt('Triage', 'Rank incoming issues by severity.'),
  ]);

  test('matches a substring of the prompt name ignoring case', () => {
    expect(filterPickerOptions('REL', options).map((option) => option.title)).toEqual([
      'Release notes',
    ]);
  });

  test('matches a substring of the prompt body', () => {
    expect(filterPickerOptions('severity', options).map((option) => option.title)).toEqual([
      'Triage',
    ]);
  });

  test('returns every option for an empty query and none for an unknown query', () => {
    expect(filterPickerOptions('', options)).toHaveLength(3);
    expect(filterPickerOptions('xyz', options)).toHaveLength(0);
  });
});

describe('pickerEmptyLine', () => {
  test('reports the query when saved prompts do not match', () => {
    const line = pickerEmptyLine({
      optionCount: 3,
      loading: false,
      query: 'nope',
      strings: PROMPT_STRINGS,
    });
    expect(line).toBe('No prompts match "nope"');
  });

  test('reports loading before the first prompt arrives', () => {
    const line = pickerEmptyLine({
      optionCount: 0,
      loading: true,
      query: '',
      strings: PROMPT_STRINGS,
    });
    expect(line).toBe('Loading prompts…');
  });

  test('reports an empty prompt list once loading finished', () => {
    const line = pickerEmptyLine({
      optionCount: 0,
      loading: false,
      query: '',
      strings: PROMPT_STRINGS,
    });
    expect(line).toBe('No saved prompts');
  });
});
