import { Injectable } from '@harnesys/brix';
import { isUsageKind } from '@harnesys/contracts';
import type { ProviderModelProbeResult } from '@harnesys/studio-shared';
import { isModelKind, isModelKindSupported, toBinding } from 'harnesys';
import { ModelProbePort } from '../../domain/model-execution/model-probe.port.ts';
import { LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { ProviderValidationException } from '../../domain/provider/provider.error.ts';
import { measuredCall } from '../../domain/usage/measured-call.ts';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';
import { requireProvider } from './provider.helpers.ts';
import { ProviderKeys } from './provider-keys.ts';

const PROBE_ERROR_PREVIEW_CHARS = 400;

export interface ProbeProviderModelRequest {
  orgId: string;
  providerId: string;
  name: string;
  kind?: string;
  metadata?: unknown;
}

@Injectable()
export class ProbeProviderModelUseCase {
  constructor(
    private readonly providers: LlmProviderPort,
    private readonly keys: ProviderKeys,
    private readonly probe: ModelProbePort,
    private readonly ledger: ModelCallLedgerPort,
  ) {}

  async execute(request: ProbeProviderModelRequest): Promise<ProviderModelProbeResult> {
    const name = request.name?.trim();
    if (!name) {
      throw new ProviderValidationException('model name cannot be empty');
    }
    const kind = request.kind?.trim() || 'chat';
    if (isModelKind(kind) && !isModelKindSupported(kind)) {
      throw new ProviderValidationException(`model kind "${kind}" is not supported yet`);
    }
    if (!isModelKind(kind)) {
      throw new ProviderValidationException(`unknown model kind "${kind}"`);
    }
    const provider = await requireProvider(this.providers, request.orgId, request.providerId);
    const apiKey = await this.keys.resolveApiKey(request.orgId, provider.id, provider.apiKey);
    const record = { name, ...(plainObject(request.metadata) ?? {}), kind };
    const binding = toBinding(
      {
        name: provider.name,
        driver: provider.driver,
        apiUrl: provider.apiUrl ?? undefined,
        headers: provider.headers,
        apiKey,
        enabled: provider.enabled,
        models: [record],
      },
      record,
    );
    const started = Date.now();
    try {
      const outcome = isUsageKind(kind)
        ? await measuredCall(
            (entry) => this.ledger.record(request.orgId, entry),
            {
              kind,
              purpose: 'model.probe',
              model: binding.model.name,
              modelId: binding.model.id ?? null,
            },
            () => this.probe.probe(binding, kind),
            (outcome) => outcome.usage,
          )
        : await this.probe.probe(binding, kind);
      return {
        ok: true,
        kind,
        durationMs: Date.now() - started,
        summary: outcome.summary,
        ...(outcome.detail ? { detail: outcome.detail } : {}),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        kind,
        durationMs: Date.now() - started,
        summary: 'Probe failed',
        detail: message.slice(0, PROBE_ERROR_PREVIEW_CHARS),
      };
    }
  }
}

function plainObject(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}
