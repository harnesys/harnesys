import { PencilIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import {
  filterPickerOptions,
  type PickerOption,
  type PickerRowEdit,
  type PickerStrings,
  pickerEmptyLine,
} from '../model/picker-option';
import { type PromptPickerOption, promptRowEdit } from '../model/prompt-picker-source';
import type { SkillOption } from '../model/skill-source';
export interface PickerAnchor {
  left: number;
  bottom: number;
}
interface PickerState<T extends PickerOption> {
  items: readonly T[];
  safeActive: number;
  query: string;
  onPick(option: T): void;
  onClose(): void;
  onEsc(): void;
}
type SetActive = (update: number | ((index: number) => number)) => void;
type SetQuery = (update: (value: string) => string) => void;
function handleArrow<T extends PickerOption>(
  event: KeyboardEvent,
  state: PickerState<T>,
  setActive: SetActive,
): boolean {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
    return false;
  }
  if (state.items.length === 0) {
    return false;
  }
  consume(event);
  const step = event.key === 'ArrowDown' ? 1 : state.items.length - 1;
  setActive((index) => (index + step) % state.items.length);
  return true;
}
function handleEnter<T extends PickerOption>(event: KeyboardEvent, state: PickerState<T>): void {
  if (event.key !== 'Enter' || event.shiftKey) {
    return;
  }
  consume(event);
  const picked = state.items[state.safeActive] ?? state.items[0];
  if (picked) {
    state.onPick(picked);
  }
}
function handleBackspace<T extends PickerOption>(
  event: KeyboardEvent,
  state: PickerState<T>,
  setQuery: SetQuery,
  setActive: SetActive,
): void {
  if (event.key !== 'Backspace') {
    return;
  }
  consume(event);
  if (state.query.length > 0) {
    setQuery((value) => value.slice(0, -1));
    setActive(0);
  } else {
    state.onClose();
  }
}
function handleCharKey(event: KeyboardEvent, setQuery: SetQuery, setActive: SetActive): void {
  if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }
  consume(event);
  const char = event.key;
  setQuery((value) => value + char);
  setActive(0);
}
function handlePickerKey<T extends PickerOption>(
  event: KeyboardEvent,
  state: PickerState<T>,
  setActive: SetActive,
  setQuery: SetQuery,
): void {
  if (event.isComposing || event.defaultPrevented) {
    return;
  }
  if (event.key === 'Escape') {
    consume(event);
    state.onEsc();
    return;
  }
  if (handleArrow(event, state, setActive)) {
    return;
  }
  handleEnter(event, state);
  if (event.defaultPrevented) {
    return;
  }
  handleBackspace(event, state, setQuery, setActive);
  if (event.defaultPrevented) {
    return;
  }
  handleCharKey(event, setQuery, setActive);
}
export interface PickerSearchFieldProps {
  value: string;
  placeholder: string;
  testId: string;
}
export function PickerSearchField({ value, placeholder, testId }: PickerSearchFieldProps) {
  return (
    <div className="border-border border-b px-2 py-2">
      <div className="relative min-w-0">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={value}
          readOnly
          tabIndex={-1}
          placeholder={placeholder}
          aria-label={placeholder}
          className="h-8 pl-8"
          data-testid={testId}
        />
      </div>
    </div>
  );
}
interface PickerMenuProps<T extends PickerOption> {
  options: readonly T[];
  loading: boolean;
  anchor: PickerAnchor;
  testId: string;
  searchTestId: string;
  ariaLabel: string;
  strings: PickerStrings;
  titleClassName: string;
  rowEdit?(option: T): PickerRowEdit | null;
  footer?: ReactNode;
  onPick(option: T): void;
  onClose(): void;
  onEsc(): void;
}
export interface PickerRowProps<T extends PickerOption> {
  option: T;
  active: boolean;
  titleClassName: string;
  edit: PickerRowEdit | null;
  onActive(): void;
  onPick(): void;
}
export function PickerRow<T extends PickerOption>({
  option,
  active,
  titleClassName,
  edit,
  onActive,
  onPick,
}: PickerRowProps<T>) {
  return (
    <li
      className={`flex items-center gap-1 rounded-md pr-1 transition-colors ${active ? 'bg-accent text-accent-foreground' : 'hover:bg-muted/60'}`}
    >
      <button
        type="button"
        data-active={active}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-md px-3 py-2 text-left text-sm"
        onMouseEnter={onActive}
        onClick={onPick}
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className={titleClassName}>{option.title}</span>
          <span className="line-clamp-2 text-muted-foreground text-xs">{option.description}</span>
        </div>
      </button>
      {edit ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={edit.label}
          title={edit.label}
          data-testid={edit.testId}
          tabIndex={-1}
          className="shrink-0"
          onMouseEnter={onActive}
          onClick={edit.onClick}
        >
          <PencilIcon />
        </Button>
      ) : null}
    </li>
  );
}
export function PickerMenu<T extends PickerOption>({
  options,
  loading,
  anchor,
  testId,
  searchTestId,
  ariaLabel,
  strings,
  titleClassName,
  rowEdit,
  footer,
  onPick,
  onClose,
  onEsc,
}: PickerMenuProps<T>) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const items = filterPickerOptions(query, options);
  const safeActive = active < items.length ? active : 0;
  const latest = useRef<PickerState<T>>({ items, safeActive, query, onPick, onClose, onEsc });
  latest.current = { items, safeActive, query, onPick, onClose, onEsc };
  const listRef = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, []);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      handlePickerKey(event, latest.current, setActive, setQuery);
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
  const emptyLine = pickerEmptyLine({ optionCount: options.length, loading, query, strings });
  return (
    <div
      className="z-50 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-md"
      data-testid={testId}
      data-modal="true"
      role="dialog"
      aria-label={ariaLabel}
      style={{ position: 'fixed', left: anchor.left, bottom: anchor.bottom }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <PickerSearchField value={query} placeholder={strings.placeholder} testId={searchTestId} />
      <ul ref={listRef} className="max-h-[60vh] overflow-y-auto py-1">
        {items.map((option, index) => (
          <PickerRow
            key={option.id}
            option={option}
            active={index === safeActive}
            titleClassName={titleClassName}
            edit={rowEdit ? rowEdit(option) : null}
            onActive={() => setActive(index)}
            onPick={() => onPick(option)}
          />
        ))}
        {items.length === 0 ? (
          <li className="px-3 py-2 text-muted-foreground text-xs">{emptyLine}</li>
        ) : null}
      </ul>
      {footer ? <div className="border-border border-t p-1">{footer}</div> : null}
    </div>
  );
}
export interface SkillPickerProps {
  options: readonly SkillOption[];
  loading: boolean;
  anchor: PickerAnchor;
  onPick(option: SkillOption): void;
  onClose(): void;
  onEsc(): void;
}
const SKILL_STRINGS: PickerStrings = {
  placeholder: 'Search skills',
  loading: 'Loading skills…',
  empty: 'The agent has no available skills',
  noMatch: (query) => `No skills match "${query}"`,
};
export function SkillPicker({
  options,
  loading,
  anchor,
  onPick,
  onClose,
  onEsc,
}: SkillPickerProps) {
  const items = options.map((option) => ({
    id: option.name,
    title: option.name,
    description: option.description,
    skill: option,
  }));
  return (
    <PickerMenu
      options={items}
      loading={loading}
      anchor={anchor}
      testId="skill-picker"
      searchTestId="skill-picker-search"
      ariaLabel="Attach a skill"
      strings={SKILL_STRINGS}
      titleClassName="font-mono font-medium text-xs"
      onPick={(item) => onPick(item.skill)}
      onClose={onClose}
      onEsc={onEsc}
    />
  );
}
export interface PromptPickerProps {
  options: readonly PromptPickerOption[];
  loading: boolean;
  error: string | null;
  anchor: PickerAnchor;
  onPick(option: PromptPickerOption): void;
  onEdit(option: PromptPickerOption): void;
  onCreate?(): void;
  onClose(): void;
  onEsc(): void;
}
export function PromptPicker({
  options,
  loading,
  error,
  anchor,
  onPick,
  onEdit,
  onCreate,
  onClose,
  onEsc,
}: PromptPickerProps) {
  const strings: PickerStrings = {
    placeholder: 'Search prompts',
    loading: 'Loading prompts…',
    empty: error ?? 'No saved prompts',
    noMatch: (query) => `No prompts match "${query}"`,
  };
  return (
    <PickerMenu
      options={options}
      loading={loading}
      anchor={anchor}
      testId="prompt-picker"
      searchTestId="prompt-picker-search"
      ariaLabel="Insert a prompt"
      strings={strings}
      titleClassName="truncate font-medium text-sm"
      rowEdit={(option) => promptRowEdit(option, onEdit)}
      footer={
        onCreate ? (
          <button
            type="button"
            data-testid="prompt-picker-new"
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={onCreate}
          >
            <PlusIcon className="size-4" />
            New prompt
          </button>
        ) : null
      }
      onPick={onPick}
      onClose={onClose}
      onEsc={onEsc}
    />
  );
}
function consume(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopPropagation();
}
