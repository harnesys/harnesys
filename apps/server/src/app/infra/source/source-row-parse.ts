import type { Logger } from '@harnesys/brix';
import type {
  SourceAvailability,
  SourceDistribution,
  SourceVcs,
  UiVisibility,
} from '@harnesys/contracts';
import {
  SourceAvailabilitySchema,
  SourceDistributionSchema,
  SourceVcsSchema,
  UiVisibilitySchema,
} from '@harnesys/contracts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';

export function parseVcs(raw: string | null): SourceVcs | null {
  if (raw === null) {
    return null;
  }
  try {
    const json: unknown = JSON.parse(raw);
    const parsed = SourceVcsSchema.safeParse(json);
    if (parsed.success) {
      return parsed.data;
    }
  } catch {
    // fall through
  }
  return null;
}

export function parseAvailability(raw: string): SourceAvailability {
  try {
    const json: unknown = JSON.parse(raw);
    const parsed = SourceAvailabilitySchema.safeParse(json);
    if (parsed.success) {
      return parsed.data;
    }
  } catch {
    // fall through
  }
  return { hostIds: [] };
}

export function asVisibility(value: string): UiVisibility {
  const parsed = UiVisibilitySchema.safeParse(value);
  return parsed.success ? parsed.data : 'org';
}

export function parseDistribution(raw: string, logger: Logger): SourceDistribution {
  try {
    const json: unknown = JSON.parse(raw);
    const parsed = SourceDistributionSchema.safeParse(json);
    if (parsed.success) {
      return parsed.data;
    }
    if (distributionKind(json) === 'ssh') {
      throw new SourcePathInvalidException('source distribution is invalid for kind ssh');
    }
    logger.warn(
      { kind: distributionKind(json) },
      'source distribution failed validation; using host-bound fallback',
    );
  } catch (error) {
    if (error instanceof SourcePathInvalidException) {
      throw error;
    }
    logger.warn({ kind: null }, 'source distribution is not valid JSON; using host-bound fallback');
  }
  return { kind: 'host-bound', hostId: '00000000-0000-4000-8000-000000000000' };
}

function distributionKind(value: unknown): string | null {
  if (!value || typeof value !== 'object' || !('kind' in value)) {
    return null;
  }
  const kind = (value as { kind: unknown }).kind;
  return typeof kind === 'string' ? kind : null;
}
