import { SearchIcon, XIcon } from 'lucide-react';
import { type RefObject, useEffect } from 'react';
import { Input } from '@/shared/ui/input';
import { normalizeSettingsQuery } from '@/widgets/settings-nav/settings-search-text';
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
    const needle = normalizeSettingsQuery(query);
    const registry = typeof CSS !== 'undefined' ? CSS.highlights : undefined;
    if (!registry) {
      return;
    }
    if (!needle) {
      registry.delete(HIGHLIGHT_NAME);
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
          return (node.nodeValue ?? '').toLowerCase().includes(needle)
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP;
        },
      });
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const lower = (node.nodeValue ?? '').toLowerCase();
        let index = lower.indexOf(needle);
        while (index !== -1) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + needle.length);
          ranges.push(range);
          index = lower.indexOf(needle, index + needle.length);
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
