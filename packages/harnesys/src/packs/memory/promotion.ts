export interface PromotionBlock {
  id?: string;
  date: string;
  text: string;
}

export const PROMOTION_MARKER = '<!-- memory:promotion ';

export function promotionEntryOf(block: PromotionBlock): string {
  return `- [${block.date}] ${block.text}`;
}

export function appendPromotionBlock(instructions: string, block: PromotionBlock): string {
  const entry = promotionEntryOf(block);
  if (instructions.includes(entry)) {
    return instructions;
  }
  if (block.id !== undefined && instructions.includes(`${PROMOTION_MARKER}${block.id} `)) {
    return instructions;
  }
  if (instructions.length === 0) {
    return entry;
  }
  return `${instructions}\n\n${entry}`;
}
