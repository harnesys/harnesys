import type { WorkflowArtifact } from '@harnesys/contracts';
import { workflowArtifactContentUrl } from '@/shared/api/workflows';
import { errorCodeOf, errorStatusOf } from './run-errors';
import { formatBytes } from './run-format';

export interface ArtifactErrorInfo {
  kind: 'forbidden' | 'not_found' | 'other';
  status: number | null;
  title: string;
  description: string;
}

type ArtifactUrlFields = Pick<WorkflowArtifact, 'id' | 'storageRef'>;

/**
 * Prefers the org-scoped artifact content endpoint whenever the artifact carries an id.
 * Only falls back to a direct reference for URL-like legacy storage refs.
 */
export function artifactContentUrl(
  orgId: string,
  artifact: ArtifactUrlFields,
  buildUrl: (orgId: string, artifactId: string) => string = workflowArtifactContentUrl,
): string | null {
  const id = artifact.id.trim();
  if (id.length > 0) {
    return buildUrl(orgId, id);
  }
  const ref = artifact.storageRef.trim();
  if (/^https?:\/\//i.test(ref) || ref.startsWith('/api/')) {
    return ref;
  }
  return null;
}

export function artifactLabel(artifact: Pick<WorkflowArtifact, 'id' | 'name'>): string {
  const name = artifact.name?.trim() ?? '';
  if (name.length > 0) {
    return name;
  }
  return `Artifact ${artifact.id.slice(0, 8)}`;
}

export function artifactDownloadName(
  artifact: Pick<WorkflowArtifact, 'id' | 'name' | 'contentType'>,
): string {
  const label = artifactLabel(artifact).replace(/[\\/:*?"<>|]+/g, '-');
  if (label.includes('.')) {
    return label;
  }
  if (artifact.contentType === 'application/json') {
    return `${label}.json`;
  }
  if (artifact.contentType.startsWith('text/')) {
    return `${label}.txt`;
  }
  return label;
}

export function artifactMeta(
  artifact: Pick<WorkflowArtifact, 'contentType' | 'bytes' | 'retention'>,
): string {
  return `${artifact.contentType} · ${formatBytes(artifact.bytes)} · ${artifact.retention}`;
}

export function classifyArtifactError(error: unknown): ArtifactErrorInfo {
  const status = errorStatusOf(error);
  const code = errorCodeOf(error);
  if (status === 404) {
    return {
      kind: 'not_found',
      status,
      title: 'Artifact not found',
      description: 'The artifact may have expired, been deleted, or its content is missing.',
    };
  }
  if (status === 403 || code === 'policy_denied') {
    return {
      kind: 'forbidden',
      status,
      title: 'Not allowed',
      description: 'You do not have permission to access this artifact.',
    };
  }
  const record =
    error !== null && typeof error === 'object' ? (error as Record<string, unknown>) : null;
  let rawMessage = '';
  if (error instanceof Error) {
    rawMessage = error.message;
  } else if (record !== null && typeof record.message === 'string') {
    rawMessage = record.message;
  }
  const message =
    rawMessage.trim().length > 0 ? rawMessage : 'Could not load the artifact content.';
  return {
    kind: 'other',
    status,
    title: 'Could not load artifact',
    description: message,
  };
}
