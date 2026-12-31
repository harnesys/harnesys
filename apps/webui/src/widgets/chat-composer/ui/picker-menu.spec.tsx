import { describe, expect, test } from 'bun:test';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { type PromptPickerOption, promptRowEdit } from '../model/prompt-picker-source';
import { type PickerAnchor, PickerRow, PickerSearchField, PromptPicker } from './picker-menu';
import { SkillPicker } from './skill-picker';

const ANCHOR: PickerAnchor = { left: 16, bottom: 24 };

function promptOption(
  id: string,
  name: string,
  description: string,
  canEdit = true,
): PromptPickerOption {
  return {
    id,
    title: name,
    description,
    prompt: {
      id,
      name,
      description,
      summary: description.slice(0, 20),
      skills: [],
      origin: { kind: 'custom' },
      canEdit,
      canDelete: canEdit,
    },
  };
}

const noop = () => undefined;

function findElement(
  node: ReactNode,
  match: (props: Record<string, unknown>) => boolean,
): ReactElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child as ReactNode, match);
      if (found) {
        return found;
      }
    }
    return null;
  }
  if (!isValidElement(node)) {
    return null;
  }
  const props = node.props as Record<string, unknown>;
  if (match(props)) {
    return node;
  }
  return findElement(props.children as ReactNode, match);
}

function clickOf(element: ReactElement | null): (() => void) | undefined {
  if (!element) {
    return undefined;
  }
  return (element.props as { onClick?: () => void }).onClick;
}

describe('SkillPicker', () => {
  const html = renderToStaticMarkup(
    <SkillPicker
      options={[{ name: 'review', description: 'Review a change' }]}
      loading={false}
      anchor={ANCHOR}
      onPick={noop}
      onClose={noop}
      onEsc={noop}
    />,
  );

  test('shows a visible search field at the top of the popup', () => {
    expect(html).toContain('data-testid="skill-picker"');
    expect(html).toContain('data-testid="skill-picker-search"');
    expect(html).toContain('placeholder="Search skills"');
  });

  test('keeps the search field out of the focus order so typing stays in the editor', () => {
    expect(html).toContain('readOnly=""');
    expect(html).toContain('tabindex="-1"');
    expect(html.indexOf('skill-picker-search')).toBeLessThan(html.indexOf('Review a change'));
  });

  test('lists the available skills', () => {
    expect(html).toContain('review');
    expect(html).toContain('Review a change');
  });

  test('has no edit button', () => {
    expect(html).not.toContain('Edit prompt');
    expect(html).not.toContain('skill-picker-edit');
    expect(html).not.toContain('prompt-picker-edit');
  });

  test('shows New skill and Create skill footer actions in order', () => {
    const withActions = renderToStaticMarkup(
      <SkillPicker
        options={[{ name: 'review', description: 'Review a change' }]}
        loading={false}
        anchor={ANCHOR}
        onCreate={noop}
        onCreateWithAgent={noop}
        onPick={noop}
        onClose={noop}
        onEsc={noop}
      />,
    );
    expect(withActions).toContain('data-testid="skill-picker-new"');
    expect(withActions).toContain('data-testid="skill-picker-create-with-agent"');
    expect(withActions).toContain('New skill');
    expect(withActions).toContain('Create skill');
    expect(withActions.indexOf('Review a change')).toBeLessThan(
      withActions.indexOf('skill-picker-new'),
    );
    expect(withActions.indexOf('skill-picker-new')).toBeLessThan(
      withActions.indexOf('skill-picker-create-with-agent'),
    );
  });

  test('hides Create skill when the agent creation handler is unavailable', () => {
    expect(html).not.toContain('skill-picker-create-with-agent');
    expect(html).not.toContain('Create skill');
  });
});

describe('PickerSearchField', () => {
  test('renders the current query so typing is visible', () => {
    const html = renderToStaticMarkup(
      <PickerSearchField value="rev" placeholder="Search skills" testId="skill-picker-search" />,
    );
    expect(html).toContain('value="rev"');
    expect(html).toContain('placeholder="Search skills"');
  });
});

describe('PromptPicker', () => {
  test('lists saved prompts with their body as the description', () => {
    const html = renderToStaticMarkup(
      <PromptPicker
        options={[promptOption('p1', 'Review', 'Review this diff for regressions.')]}
        loading={false}
        error={null}
        anchor={ANCHOR}
        onPick={noop}
        onEdit={noop}
        onClose={noop}
        onEsc={noop}
      />,
    );
    expect(html).toContain('data-testid="prompt-picker"');
    expect(html).toContain('data-testid="prompt-picker-search"');
    expect(html).toContain('placeholder="Search prompts"');
    expect(html).toContain('Review');
    expect(html).toContain('Review this diff for regressions.');
  });

  test('shows the empty state while prompts load and when none are saved', () => {
    const loading = renderToStaticMarkup(
      <PromptPicker
        options={[]}
        loading
        error={null}
        anchor={ANCHOR}
        onPick={noop}
        onEdit={noop}
        onClose={noop}
        onEsc={noop}
      />,
    );
    expect(loading).toContain('Loading prompts…');
    const empty = renderToStaticMarkup(
      <PromptPicker
        options={[]}
        loading={false}
        error={null}
        anchor={ANCHOR}
        onPick={noop}
        onEdit={noop}
        onClose={noop}
        onEsc={noop}
      />,
    );
    expect(empty).toContain('No saved prompts');
  });

  test('gives every editable prompt its own pencil button next to the row button', () => {
    const html = renderToStaticMarkup(
      <PromptPicker
        options={[
          promptOption('p1', 'Review', 'Review this diff for regressions.'),
          promptOption('p2', 'Triage', 'Rank incoming issues by severity.'),
        ]}
        loading={false}
        error={null}
        anchor={ANCHOR}
        onPick={noop}
        onEdit={noop}
        onClose={noop}
        onEsc={noop}
      />,
    );
    expect(html).toContain('data-testid="prompt-picker-edit-p1"');
    expect(html).toContain('data-testid="prompt-picker-edit-p2"');
    expect(html).toContain('aria-label="Edit prompt"');
    expect(html).toContain('title="Edit prompt"');
  });

  test('keeps the pencil outside the row button so buttons are never nested', () => {
    const html = renderToStaticMarkup(
      <PromptPicker
        options={[promptOption('p1', 'Review', 'Review this diff for regressions.')]}
        loading={false}
        error={null}
        anchor={ANCHOR}
        onPick={noop}
        onEdit={noop}
        onClose={noop}
        onEsc={noop}
      />,
    );
    expect(html.indexOf('</button>')).toBeLessThan(html.indexOf('prompt-picker-edit-p1'));
  });

  test('renders a New prompt button at the bottom when creation is available', () => {
    const html = renderToStaticMarkup(
      <PromptPicker
        options={[promptOption('p1', 'Review', 'Review this diff for regressions.')]}
        loading={false}
        error={null}
        anchor={ANCHOR}
        onPick={noop}
        onEdit={noop}
        onCreate={noop}
        onClose={noop}
        onEsc={noop}
      />,
    );
    expect(html).toContain('data-testid="prompt-picker-new"');
    expect(html).toContain('New prompt');
    expect(html.indexOf('Review this diff for regressions.')).toBeLessThan(
      html.indexOf('prompt-picker-new'),
    );
  });

  test('hides the New prompt button when creation is unavailable', () => {
    const html = renderToStaticMarkup(
      <PromptPicker
        options={[]}
        loading={false}
        error={null}
        anchor={ANCHOR}
        onPick={noop}
        onEdit={noop}
        onClose={noop}
        onEsc={noop}
      />,
    );
    expect(html).not.toContain('prompt-picker-new');
  });

  test('skips the pencil for prompts that cannot be edited', () => {
    const html = renderToStaticMarkup(
      <PromptPicker
        options={[promptOption('p1', 'Plugin prompt', 'Owned by a plugin.', false)]}
        loading={false}
        error={null}
        anchor={ANCHOR}
        onPick={noop}
        onEdit={noop}
        onClose={noop}
        onEsc={noop}
      />,
    );
    expect(html).toContain('Plugin prompt');
    expect(html).not.toContain('prompt-picker-edit');
  });
});

describe('promptRowEdit', () => {
  test('edits the prompt the pencil belongs to instead of inserting it', () => {
    const option = promptOption('p1', 'Review', 'Review this diff for regressions.');
    const edited: PromptPickerOption[] = [];
    const row = PickerRow<PromptPickerOption>({
      option,
      active: true,
      titleClassName: 'font-medium text-sm',
      edit: promptRowEdit(option, (target) => edited.push(target)),
      onActive: noop,
      onPick: noop,
    });
    const editButton = findElement(
      row,
      (props) => props['data-testid'] === 'prompt-picker-edit-p1',
    );
    expect(editButton).not.toBeNull();
    clickOf(editButton)?.();
    expect(edited).toEqual([option]);
  });

  test('picking the row still inserts that prompt', () => {
    const option = promptOption('p1', 'Review', 'Review this diff for regressions.');
    const picked: PromptPickerOption[] = [];
    const row = PickerRow<PromptPickerOption>({
      option,
      active: true,
      titleClassName: 'font-medium text-sm',
      edit: promptRowEdit(option, noop),
      onActive: noop,
      onPick: () => picked.push(option),
    });
    const rowButton = findElement(row, (props) => props['data-active'] !== undefined);
    expect(rowButton).not.toBeNull();
    clickOf(rowButton)?.();
    expect(picked).toEqual([option]);
  });

  test('returns nothing for prompts that cannot be edited', () => {
    const option = promptOption('p1', 'Plugin prompt', 'Owned by a plugin.', false);
    expect(promptRowEdit(option, noop)).toBeNull();
  });
});
