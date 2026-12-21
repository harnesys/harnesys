/** Computes the expiry timestamp of an artifact from its retention policy (`<n><m|h|d>`). */
export function workflowArtifactExpiredAt(artifact: {
  retention: string;
  createdAt: string;
}): string {
  const match = /^(\d+)([hmd])$/.exec(artifact.retention);
  if (match === null) {
    return '9999-12-31T23:59:59.999Z';
  }
  const amount = Number.parseInt(match[1] as string, 10);
  const unit = match[2];
  let unitMs = 60_000;
  if (unit === 'h') {
    unitMs = 3_600_000;
  } else if (unit === 'd') {
    unitMs = 86_400_000;
  }
  const ms = amount * unitMs;
  const created = Date.parse(artifact.createdAt);
  if (!Number.isFinite(created)) {
    return '9999-12-31T23:59:59.999Z';
  }
  return new Date(created + ms).toISOString();
}
