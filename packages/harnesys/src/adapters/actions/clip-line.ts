export interface ClippedLine {
  text: string;
  clipped: boolean;
}

export const LINE_CLIP_MARKER = '… (line clipped)';

export function clipTextLine(line: string, maxChars: number): ClippedLine {
  const clean = line.replace(/[\r\n]+$/, '');
  if (clean.length <= maxChars) {
    return { text: clean, clipped: false };
  }
  const sliced = clean.slice(0, maxChars);
  const last = sliced.charCodeAt(sliced.length - 1);
  const text = last >= 0xd800 && last <= 0xdbff ? sliced.slice(0, -1) : sliced;
  return { text: `${text}${LINE_CLIP_MARKER}`, clipped: true };
}
