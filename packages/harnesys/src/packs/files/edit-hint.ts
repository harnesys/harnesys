import { normalizeForMatch } from './edit-match.ts';

const HINT_LINES = 12;
const HINT_LINE_LENGTH = 200;

export function notFoundError(
  previous: string,
  oldString: string,
  newString: string,
  path: string,
): string {
  const replacement = newString.replaceAll('\r\n', '\n');
  if (
    replacement.trim().length >= 20 &&
    normalizeForMatch(previous).includes(normalizeForMatch(replacement))
  ) {
    return `old_string not found in ${path}; new_string is already in the file, so this edit may already be applied`;
  }
  const closest = closestLine(previous, oldString);
  let hint = 're-read the file: the text may have changed or differ from your memory';
  if (closest !== null) {
    hint += `; the closest existing line is ${closest.line}: ${closest.text}`;
  }
  const lines = closestLines(previous, oldString);
  return `old_string not found in ${path}; ${hint}${lines === undefined ? '' : `\n\n${lines}`}`;
}

function closestLines(previous: string, oldString: string): string | undefined {
  const lines = previous.split('\n');
  const search = oldString.replaceAll('\r\n', '\n').split('\n');
  const key = (line: string) => normalizeForMatch(line).replace(/\s+/g, ' ').trim();
  const distinct = (line: string) => /[\p{L}\p{N}]/u.test(line);
  const positions = new Map<string, number[]>();
  lines.forEach((line, index) => {
    const value = key(line);
    if (!distinct(value)) {
      return;
    }
    const found = positions.get(value);
    if (found === undefined) {
      positions.set(value, [index]);
    } else {
      found.push(index);
    }
  });
  const votes = new Map<number, number>();
  const wanted = search.filter((line, offset) => {
    const value = key(line);
    if (!distinct(value)) {
      return false;
    }
    for (const index of positions.get(value) ?? []) {
      votes.set(index - offset, (votes.get(index - offset) ?? 0) + 1);
    }
    return true;
  }).length;
  const [start, count] = [...votes].reduce<[number, number]>(
    (best, vote) => (vote[1] > best[1] ? vote : best),
    [0, 0],
  );
  if (count === 0 || count * 2 < wanted) {
    return undefined;
  }
  const matched = search.flatMap((line, offset) => {
    const value = key(line);
    const index = start + offset;
    return value !== '' && index >= 0 && index < lines.length && key(lines[index] ?? '') === value
      ? [index]
      : [];
  });
  const from = matched[0];
  if (from === undefined) {
    return undefined;
  }
  const to = Math.min((matched.at(-1) ?? from) + 1, from + HINT_LINES);
  return [
    'The closest lines in the file:',
    ...lines
      .slice(from, to)
      .map(
        (line, index) =>
          `${from + index + 1}: ${line.length > HINT_LINE_LENGTH ? `${line.slice(0, HINT_LINE_LENGTH)}…` : line}`,
      ),
  ].join('\n');
}

function closestLine(previous: string, oldString: string): { line: number; text: string } | null {
  const needle = oldString.split('\n')[0]?.trim();
  if (!needle) {
    return null;
  }
  const lines = previous.split('\n');
  let best: { line: number; text: string } | null = null;
  let bestScore = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const score = bigramSimilarity(lines[i] ?? '', needle);
    if (score > bestScore) {
      bestScore = score;
      best = { line: i + 1, text: lines[i]?.trimStart().slice(0, 120) ?? '' };
    }
  }
  return best;
}

function bigramSimilarity(haystackLine: string, needle: string): number {
  const a = trimmedBigrams(haystackLine);
  const b = trimmedBigrams(needle);
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const [text, count] of b) {
    const seen = a.get(text) ?? 0;
    shared += Math.min(seen, count);
  }
  return (2 * shared) / (a.size + b.size);
}

function trimmedBigrams(line: string): Map<string, number> {
  const normalized = line.trim();
  const counts = new Map<string, number>();
  for (let i = 0; i < normalized.length - 1; i += 1) {
    const gram = normalized.slice(i, i + 2);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}
