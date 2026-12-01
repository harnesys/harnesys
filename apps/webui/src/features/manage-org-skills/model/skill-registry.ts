import type { SkillCandidate, SkillSearchHit } from '@harnesys/contracts';

export type SkillSortMode = 'relevance' | 'installs' | 'name';

export interface SkillHitGroup {
  hit: SkillSearchHit;
  copies: SkillSearchHit[];
}

const MIN_QUERY_LENGTH = 2;

export function isSearchableQuery(value: string): boolean {
  return value.trim().length >= MIN_QUERY_LENGTH;
}

export function groupSearchHits(hits: ReadonlyArray<SkillSearchHit>): SkillHitGroup[] {
  const buckets = new Map<string, SkillSearchHit[]>();
  for (const hit of hits) {
    const key = hit.skillId.toLowerCase();
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(hit);
      continue;
    }
    buckets.set(key, [hit]);
  }
  const groups: SkillHitGroup[] = [];
  for (const bucket of buckets.values()) {
    const sorted = [...bucket].sort((left, right) => right.installs - left.installs);
    const [hit, ...copies] = sorted;
    if (hit) {
      groups.push({ hit, copies });
    }
  }
  return groups;
}

export function sortHitGroups(
  groups: ReadonlyArray<SkillHitGroup>,
  mode: SkillSortMode,
): SkillHitGroup[] {
  const sorted = [...groups];
  if (mode === 'installs') {
    sorted.sort((left, right) => right.hit.installs - left.hit.installs);
  }
  if (mode === 'name') {
    sorted.sort((left, right) => left.hit.name.localeCompare(right.hit.name));
  }
  return sorted;
}

export function countRepositories(groups: ReadonlyArray<SkillHitGroup>): number {
  const sources = new Set<string>();
  for (const group of groups) {
    sources.add(group.hit.source);
    for (const copy of group.copies) {
      sources.add(copy.source);
    }
  }
  return sources.size;
}

export function formatInstalls(installs: number): string {
  if (installs >= 1_000_000) {
    return `${trimDecimal(installs / 1_000_000)}M`;
  }
  if (installs >= 1_000) {
    return `${trimDecimal(installs / 1_000)}k`;
  }
  return String(installs);
}

function trimDecimal(value: number): string {
  return value.toFixed(1).replace(/\.0$/, '');
}

export function findCandidateForHit(
  candidates: ReadonlyArray<SkillCandidate>,
  hit: SkillSearchHit,
): SkillCandidate | undefined {
  const wanted = hit.skillId.toLowerCase();
  const named = candidates.find((candidate) => candidate.name.toLowerCase() === wanted);
  if (named) {
    return named;
  }
  return candidates.find((candidate) => {
    const tail = candidate.subPath.toLowerCase().split('/').pop();
    return tail === wanted;
  });
}

export function shortRevision(revision: string): string {
  return revision.slice(0, 7);
}
