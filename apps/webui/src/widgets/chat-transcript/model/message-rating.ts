import type { ThreadMessageRatingValue } from '@harnesys/contracts';

export function toggleMessageRating(
  current: ThreadMessageRatingValue | null | undefined,
  clicked: ThreadMessageRatingValue,
): ThreadMessageRatingValue | null {
  return current === clicked ? null : clicked;
}
