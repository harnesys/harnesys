import { SearchIcon, XIcon } from 'lucide-react';
import { type RefObject, useEffect } from 'react';
import { Input } from '@/shared/ui/input';
import { recordSettingsPageText } from '@/widgets/settings-nav/settings-search-engine';
import { findSearchRanges, settingsQueryTokens } from '@/widgets/settings-nav/settings-search-text';
import './settings-search.css';

const HIGHLIGHT_NAME = 'settings-search';
const SKIP_SELECTOR =
  'script, style, noscript, textarea, input, select, option, [contenteditable="true"], .monaco-editor';

export function SettingsNavSearch({
  value,
  onValueChange,
}: {
  value: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <div className="px-2 pb-2">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-7 bg-sidebar-accent/40 pr-7 pl-7 text-xs"
          placeholder="Search settings"
          aria-label="Search settings"
          data-testid="settings-search"
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
        />
        {value ? (
          <button
            type="button"
            title="Clear search"
            aria-label="Clear search"
            data-testid="settings-search-clear"
            className="absolute top-1/2 right-1.5 flex size-4 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-sidebar-foreground"
            onClick={() => onValueChange('')}
          >
            <XIcon className="size-3" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Highlights the current settings query inside page text using the CSS Custom
 * Highlight API, so React-managed DOM is never mutated.
 */
export function useSettingsTextHighlight(ref: RefObject<HTMLElement | null>, query: string): void {
  useEffect(() => {
    const tokens = settingsQueryTokens(query);
    const registry = typeof CSS !== 'undefined' ? CSS.highlights : undefined;
    if (!registry || tokens.length === 0) {
      registry?.delete(HIGHLIGHT_NAME);
      return;
    }
    const root = ref.current;
    if (!root) {
      return;
    }
    const ranges: Range[] = [];
    const apply = () => {
      registry.delete(HIGHLIGHT_NAME);
      ranges.length = 0;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (node.parentElement?.closest(SKIP_SELECTOR)) {
            return NodeFilter.FILTER_REJECT;
          }
          return findSearchRanges(node.nodeValue ?? '', query).length > 0
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP;
        },
      });
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const match of findSearchRanges(node.nodeValue ?? '', query)) {
          const range = document.createRange();
          range.setStart(node, match.start);
          range.setEnd(node, match.end);
          ranges.push(range);
        }
      }
      if (ranges.length > 0) {
        registry.set(HIGHLIGHT_NAME, new Highlight(...ranges));
      }
    };
    let frame: number | null = null;
    const schedule = () => {
      if (frame !== null) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = null;
        apply();
      });
    };
    apply();
    const observer = new MutationObserver(schedule);
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
      registry.delete(HIGHLIGHT_NAME);
    };
  }, [ref, query]);
}

/** Keeps the current settings page text in the search index, including live data. */
export function useSettingsPageTextIndex(
  orgId: string,
  category: string,
  ref: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const root = ref.current;
    if (!root || !orgId) {
      return;
    }
    let timer: number | null = null;
    let last = '';
    const capture = () => {
      const text = root.innerText ?? '';
      if (text === last) {
        return;
      }
      last = text;
      recordSettingsPageText(orgId, category, text);
    };
    const schedule = () => {
      if (timer !== null) {
        return;
      }
      timer = window.setTimeout(() => {
        timer = null;
        capture();
      }, 150);
    };
    capture();
    const observer = new MutationObserver(schedule);
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, [orgId, category, ref]);
}
