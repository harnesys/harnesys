export function isExposureMap(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((entry) => entry === 'direct' || entry === 'deferred');
}
