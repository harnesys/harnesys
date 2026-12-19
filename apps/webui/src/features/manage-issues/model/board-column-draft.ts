import { BOARD_NODE_WIDTH } from './board-flow-routing';

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  і: 'i',
  ї: 'yi',
  є: 'ye',
  ґ: 'g',
};

const COLUMN_COLOR_CYCLE = [
  '#94a3b8',
  '#60a5fa',
  '#818cf8',
  '#facc15',
  '#34d399',
  '#f472b6',
  '#fb923c',
];

const COLUMN_ADD_GAP_X = 96;
const COLUMN_ADD_DEFAULT_POSITION = { x: 80, y: 80 };

export interface FlowNodePoint {
  id: string;
  position: { x: number; y: number };
}

export function statusKeyFromLabel(label: string, existingKeys: Iterable<string>): string {
  const transliterated = [...label.toLowerCase()]
    .map((character) => CYRILLIC_TO_LATIN[character] ?? character)
    .join('');
  let base = transliterated
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32)
    .replace(/_+$/g, '');
  if (base.length === 0) {
    base = 'column';
  }
  if (base.length < 2) {
    base = `${base}_column`;
  }
  const existing = new Set(existingKeys);
  if (!existing.has(base)) {
    return base;
  }
  let suffix = 2;
  for (;;) {
    const tail = `_${suffix}`;
    const candidate = `${base.slice(0, 39 - tail.length)}${tail}`;
    if (!existing.has(candidate)) {
      return candidate;
    }
    suffix += 1;
  }
}

export function suggestColumnColor(statuses: readonly { color?: string }[]): string {
  const used = new Set(
    statuses
      .map((status) => status.color?.toLowerCase())
      .filter((color): color is string => color !== undefined && color !== ''),
  );
  const unused = COLUMN_COLOR_CYCLE.find((color) => !used.has(color));
  if (unused !== undefined) {
    return unused;
  }
  return COLUMN_COLOR_CYCLE[statuses.length % COLUMN_COLOR_CYCLE.length] ?? '#94a3b8';
}

export function nextColumnPosition(
  nodes: readonly FlowNodePoint[],
  anchorId?: string | null,
): { x: number; y: number } {
  if (nodes.length === 0) {
    return COLUMN_ADD_DEFAULT_POSITION;
  }
  const rightEdge = Math.max(...nodes.map((node) => node.position.x + BOARD_NODE_WIDTH));
  const anchor =
    anchorId === null || anchorId === undefined
      ? undefined
      : nodes.find((node) => node.id === anchorId);
  const y = anchor ? anchor.position.y : Math.min(...nodes.map((node) => node.position.y));
  return { x: rightEdge + COLUMN_ADD_GAP_X, y };
}
