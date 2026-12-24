import type { QueryClient } from '@tanstack/react-query';

let activeQueryClient: QueryClient | null = null;

export function setActiveQueryClient(client: QueryClient): void {
  activeQueryClient = client;
}

export function getActiveQueryClient(): QueryClient | null {
  return activeQueryClient;
}
