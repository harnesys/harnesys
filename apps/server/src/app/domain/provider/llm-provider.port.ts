import type { ModelRateLimits } from 'harnesys';

export interface LlmProvider {
  id: string;
  orgId: string;
  name: string;
  driver: string;
  apiUrl: string | null;
  apiKey: string | null;
  headers: Record<string, string>;
  enabled: boolean;
  maxConcurrent: number | null;
  rateLimits: ModelRateLimits | null;
  createdAt: string;
  updatedAt: string;
}

export interface LlmProviderInsert {
  id: string;
  orgId: string;
  name: string;
  driver: string;
  apiUrl: string | null;
  apiKey: string | null;
  headers: Record<string, string>;
  enabled: boolean;
  maxConcurrent: number | null;
  rateLimits: ModelRateLimits | null;
  createdAt: string;
  updatedAt: string;
}

export type LlmProviderPatch = Partial<{
  name: string;
  driver: string;
  apiUrl: string | null;
  apiKey: string | null;
  headers: Record<string, string>;
  enabled: boolean;
  maxConcurrent: number | null;
  rateLimits: ModelRateLimits | null;
}>;

export abstract class LlmProviderPort {
  abstract list(orgId: string): Promise<LlmProvider[]>;
  abstract findById(orgId: string, id: string): Promise<LlmProvider | undefined>;
  abstract findByName(orgId: string, name: string): Promise<LlmProvider | undefined>;
  abstract insert(rec: LlmProviderInsert): Promise<LlmProvider>;
  abstract update(orgId: string, id: string, patch: LlmProviderPatch): Promise<LlmProvider>;
  abstract delete(orgId: string, id: string): Promise<void>;
}

export type LlmProviderRepository = LlmProviderPort;

export interface LlmModel {
  id: string;
  providerId: string;
  name: string;
  kind: string;
  metadata: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface LlmModelInsert {
  id: string;
  providerId: string;
  name: string;
  kind: string;
  metadata: unknown;
  createdAt: string;
  updatedAt: string;
}

export type LlmModelPatch = Partial<{
  name: string;
  kind: string;
  metadata: unknown;
}>;

export abstract class LlmModelPort {
  abstract listByProvider(orgId: string, providerId: string): Promise<LlmModel[]>;
  abstract findById(orgId: string, id: string): Promise<LlmModel | undefined>;
  abstract findByProviderAndName(
    orgId: string,
    providerId: string,
    name: string,
  ): Promise<LlmModel | undefined>;
  abstract insert(orgId: string, rec: LlmModelInsert): Promise<LlmModel>;
  abstract update(orgId: string, id: string, patch: LlmModelPatch): Promise<LlmModel>;
  abstract delete(orgId: string, id: string): Promise<void>;
}

export type LlmModelRepository = LlmModelPort;
