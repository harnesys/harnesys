import type { Driver, ProviderPublic, StudioCatalog } from '@harnesys/studio-shared';
import { DRIVER_LABELS } from './driver-items';

export function providerDriverLabel(driver: Driver): string {
  return DRIVER_LABELS[driver];
}

export function driverDefaultUrl(
  driver: Driver,
  catalog: StudioCatalog | undefined,
): string | undefined {
  return catalog?.drivers.find((item) => item.id === driver)?.defaultUrl;
}

export function providerModelsAttached(count: number): string {
  if (count === 0) {
    return 'no models attached';
  }
  if (count === 1) {
    return '1 model attached';
  }
  return `${count} models attached`;
}

export function providerEndpointLabel(provider: ProviderPublic, defaultUrl?: string): string {
  const url = provider.apiUrl?.trim() || defaultUrl?.trim() || '';
  if (!url) {
    return 'driver default';
  }
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function providerKeyLabel(provider: ProviderPublic): string {
  if (provider.apiKeySecretName) {
    return `secret:${provider.apiKeySecretName}`;
  }
  if (provider.hasKey) {
    return 'vault key linked';
  }
  return 'no key';
}

export function providerMatchesQuery(
  provider: ProviderPublic,
  needle: string,
  defaultUrl?: string,
): boolean {
  const endpoint = providerEndpointLabel(provider, defaultUrl);
  return [provider.name, provider.driver, provider.apiUrl ?? '', endpoint].some((value) =>
    value.toLowerCase().includes(needle),
  );
}
