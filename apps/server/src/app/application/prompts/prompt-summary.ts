const MAX_SUMMARY_LENGTH = 140;

export function derivePromptSummary(description: string): string {
  const plain = description
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= MAX_SUMMARY_LENGTH) {
    return plain;
  }
  return `${plain.slice(0, MAX_SUMMARY_LENGTH - 1).trimEnd()}…`;
}
