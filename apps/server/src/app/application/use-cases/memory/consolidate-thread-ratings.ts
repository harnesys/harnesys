import type { SessionEvent } from 'harnesys';
import type { ThreadRunRatingSignal } from '../../../domain/agent/agent-memory.port.ts';

export interface RunRatingCounts {
  likes: number;
  dislikes: number;
}

export type RunRatingSentiment = 'liked' | 'disliked' | 'neutral';

export function runRatingCountsOf(
  signals: readonly ThreadRunRatingSignal[],
): Map<string, RunRatingCounts> {
  const counts = new Map<string, RunRatingCounts>();
  for (const signal of signals) {
    counts.set(signal.runId, { likes: signal.likes, dislikes: signal.dislikes });
  }
  return counts;
}

export function runRatingSentimentOf(counts: RunRatingCounts | undefined): RunRatingSentiment {
  if (counts === undefined) {
    return 'neutral';
  }
  if (counts.likes > counts.dislikes) {
    return 'liked';
  }
  if (counts.dislikes > counts.likes) {
    return 'disliked';
  }
  return 'neutral';
}

export interface RatedEventSelection {
  pending: SessionEvent[];
  likedRunIds: Set<string>;
  dislikedRunIds: Set<string>;
}

export function applyRunRatings(
  pending: readonly SessionEvent[],
  ratings: ReadonlyMap<string, RunRatingCounts>,
): RatedEventSelection {
  const likedRunIds = new Set<string>();
  const dislikedRunIds = new Set<string>();
  const kept: SessionEvent[] = [];
  for (const event of pending) {
    if (event.runId === undefined) {
      kept.push(event);
      continue;
    }
    const sentiment = runRatingSentimentOf(ratings.get(event.runId));
    if (sentiment === 'disliked') {
      dislikedRunIds.add(event.runId);
      continue;
    }
    if (sentiment === 'liked') {
      likedRunIds.add(event.runId);
    }
    kept.push(event);
  }
  return { pending: kept, likedRunIds, dislikedRunIds };
}
