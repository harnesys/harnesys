import { create } from 'zustand';
import { SIDEBAR_ACCORDION_STORAGE_KEY } from '@/shared/config/constants';
export interface AccordionState {
  collapsed: Record<string, boolean>;
  sizes: Record<string, number>;
  order: string[];
  hidden: Record<string, boolean>;
  toggle: (id: string) => void;
  setSizes: (sizes: Record<string, number>) => void;
  setOrder: (order: string[]) => void;
  setVisibility: (id: string, visible: boolean) => void;
}
const DEFAULT_SIZES: Record<string, number> = {
  inbox: 1,
  threads: 1,
  issues: 1,
  feeds: 1,
  projects: 1,
  dashboards: 1,
  evals: 1,
  workflows: 1,
  automations: 1,
  git: 1,
  terminal: 1,
};
const DEFAULT_COLLAPSED: Record<string, boolean> = {
  inbox: false,
  threads: false,
  issues: false,
  feeds: false,
  projects: false,
  dashboards: false,
  evals: false,
  workflows: false,
  automations: true,
  git: true,
  terminal: true,
};
const DEFAULT_ORDER: string[] = [
  'inbox',
  'threads',
  'issues',
  'feeds',
  'projects',
  'dashboards',
  'evals',
  'workflows',
  'automations',
  'git',
  'terminal',
];
const LEGACY_SECTION_IDS: Record<string, string> = {
  direct: 'threads',
  channels: 'threads',
  agents: 'threads',
  conversations: 'threads',
  directory: 'threads',
  all: 'threads',
};
export function migrateLegacySectionId(id: string): string {
  return Object.hasOwn(LEGACY_SECTION_IDS, id) ? (LEGACY_SECTION_IDS[id] ?? id) : id;
}
function migrateLegacyFlags(input: Record<string, boolean> | undefined): Record<string, boolean> {
  const source = input ?? {};
  const next: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!Object.hasOwn(LEGACY_SECTION_IDS, key)) {
      next[key] = value;
    }
  }
  return next;
}
const ALL_SECTION_IDS: string[] = [...DEFAULT_ORDER];
function isValidSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
function migrateLegacySizes(input: Record<string, number> | undefined): Record<string, number> {
  const next: Record<string, number> = {};
  for (const [key, value] of Object.entries(input ?? {})) {
    next[migrateLegacySectionId(key)] = value;
  }
  return next;
}
function sanitizeSizes(input: Record<string, number> | undefined): Record<string, number> {
  const next = { ...DEFAULT_SIZES };
  const source = migrateLegacySizes(input);
  for (const key of Object.keys(next)) {
    if (isValidSize(source[key])) {
      next[key] = source[key];
    }
  }
  return next;
}
export function normalizeShares(
  expanded: string[],
  sizes: Record<string, number>,
): Record<string, number> {
  if (expanded.length === 0) {
    return {};
  }
  const weights = expanded.map((id) => (isValidSize(sizes[id]) ? (sizes[id] as number) : 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (!Number.isFinite(total) || total <= 0) {
    const equal = 1 / expanded.length;
    return Object.fromEntries(expanded.map((id) => [id, equal]));
  }
  return Object.fromEntries(expanded.map((id, index) => [id, weights[index] / total]));
}
function sanitizeOrder(input: string[] | undefined): string[] {
  const next: string[] = [];
  const seen = new Set<string>();
  for (const raw of input ?? []) {
    const id = migrateLegacySectionId(raw);
    if (DEFAULT_ORDER.includes(id) && !seen.has(id)) {
      next.push(id);
      seen.add(id);
    }
  }
  if (!seen.has('inbox')) {
    next.unshift('inbox');
    seen.add('inbox');
  }
  if (!seen.has('threads')) {
    next.splice(next.indexOf('inbox') + 1, 0, 'threads');
    seen.add('threads');
  }
  for (const id of DEFAULT_ORDER) {
    if (!seen.has(id)) {
      next.push(id);
      seen.add(id);
    }
  }
  return next;
}
function sanitizeHidden(input: Record<string, boolean> | undefined): Record<string, boolean> {
  const next: Record<string, boolean> = {};
  for (const id of ALL_SECTION_IDS) {
    next[id] = Boolean(input?.[id]);
  }
  return next;
}
function load(): {
  collapsed: Record<string, boolean>;
  sizes: Record<string, number>;
  order: string[];
  hidden: Record<string, boolean>;
} {
  try {
    const raw = localStorage.getItem(SIDEBAR_ACCORDION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        collapsed?: Record<string, boolean>;
        sizes?: Record<string, number>;
        order?: string[];
        hidden?: Record<string, boolean>;
      };
      return {
        collapsed: { ...DEFAULT_COLLAPSED, ...migrateLegacyFlags(parsed.collapsed) },
        sizes: sanitizeSizes(parsed.sizes),
        order: sanitizeOrder(parsed.order),
        hidden: sanitizeHidden(migrateLegacyFlags(parsed.hidden)),
      };
    }
  } catch {}
  return {
    collapsed: { ...DEFAULT_COLLAPSED },
    sizes: { ...DEFAULT_SIZES },
    order: [...DEFAULT_ORDER],
    hidden: sanitizeHidden(undefined),
  };
}
function persist(state: {
  collapsed: Record<string, boolean>;
  sizes: Record<string, number>;
  order: string[];
  hidden: Record<string, boolean>;
}): void {
  try {
    localStorage.setItem(SIDEBAR_ACCORDION_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}
export const useAccordionStore = create<AccordionState>((set) => {
  const initial = load();
  return {
    ...initial,
    toggle: (id) => {
      const state = useAccordionStore.getState();
      const expanding = state.collapsed[id] ?? false;
      const collapsed = { ...state.collapsed, [id]: !state.collapsed[id] };
      let sizes = state.sizes;
      if (expanding && !isValidSize(sizes[id])) {
        const others = Object.keys(DEFAULT_SIZES).filter(
          (key) => key !== id && !(collapsed[key] ?? false) && isValidSize(sizes[key]),
        );
        const average =
          others.length > 0
            ? others.reduce((sum, key) => sum + (sizes[key] as number), 0) / others.length
            : 1;
        sizes = { ...sizes, [id]: average };
      }
      persist({ collapsed, sizes, order: state.order, hidden: state.hidden });
      set({ collapsed, sizes });
    },
    setSizes: (sizes) => {
      const state = useAccordionStore.getState();
      const next = { ...state.sizes };
      for (const [key, value] of Object.entries(sizes)) {
        if (isValidSize(value)) {
          next[key] = value;
        }
      }
      persist({
        collapsed: state.collapsed,
        sizes: next,
        order: state.order,
        hidden: state.hidden,
      });
      set({ sizes: next });
    },
    setOrder: (order) => {
      const state = useAccordionStore.getState();
      const next = sanitizeOrder(order);
      persist({
        collapsed: state.collapsed,
        sizes: state.sizes,
        order: next,
        hidden: state.hidden,
      });
      set({ order: next });
    },
    setVisibility: (id, visible) => {
      const state = useAccordionStore.getState();
      if (!ALL_SECTION_IDS.includes(id)) {
        return;
      }
      const hidden = { ...state.hidden, [id]: !visible };
      persist({ collapsed: state.collapsed, sizes: state.sizes, order: state.order, hidden });
      set({ hidden });
    },
  };
});
