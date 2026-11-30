import type { PackConfig, ProviderPublic } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { decisionCapabilities } from 'harnesys/domain';
import { memoryStatusQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { providersQuery } from '@/shared/api/providers';
import { Badge } from '@/shared/ui/badge';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';

const ORG_DEFAULT = 'org-default';
const BAILIAN_URL_FORMAT = 'https://{WorkspaceId}.{region}.maas.aliyuncs.com/compatible-mode/v1';
const TRANSPORT_LABELS: Record<string, string> = {
  openrouter: 'OpenRouter decisions',
  typesafe: 'Bailian System One',
};
const QUESTION_ORDER = ['boolean', 'choice', 'score', 'box'] as const;

interface DecisionModelOption {
  value: string;
  label: string;
  provider: string;
  model: string;
  driver: string;
  apiUrl: string | null;
  enabled: boolean;
  metadata: unknown;
  attached: boolean;
}

function optionsOf(providers: ProviderPublic[]): DecisionModelOption[] {
  return providers.flatMap((provider) =>
    provider.models
      .filter((model) => model.kind === 'decision')
      .map((model) => ({
        value: JSON.stringify({ provider: provider.name, model: model.name }),
        label: `${provider.name} / ${model.name}`,
        provider: provider.name,
        model: model.name,
        driver: provider.driver,
        apiUrl: provider.apiUrl ?? null,
        enabled: provider.enabled,
        metadata: model.metadata,
        attached: true,
      })),
  );
}

function pinnedOption(spec: Record<string, unknown>): DecisionModelOption | null {
  const { provider, model } = spec;
  if (typeof provider !== 'string' || provider === '') {
    return null;
  }
  if (typeof model !== 'string' || model === '') {
    return null;
  }
  return {
    value: JSON.stringify({ provider, model }),
    label: `${provider} / ${model}`,
    provider,
    model,
    driver: '',
    apiUrl: null,
    enabled: true,
    metadata: undefined,
    attached: false,
  };
}

function optionOf(
  options: DecisionModelOption[],
  provider: string | undefined,
  model: string | undefined,
): DecisionModelOption | undefined {
  if (provider === undefined || model === undefined) {
    return undefined;
  }
  return options.find((item) => item.provider === provider && item.model === model);
}

function rateLimitLabel(metadata: unknown): string | undefined {
  if (typeof metadata !== 'object' || metadata === null) {
    return undefined;
  }
  const raw = (metadata as { rateLimits?: unknown }).rateLimits;
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const limits = raw as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of ['rpm', 'rpd', 'tpm', 'tpd'] as const) {
    const value = limits[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      parts.push(`${value} ${key}`);
    }
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

function Capabilities({ option, resolved }: { option: DecisionModelOption; resolved: boolean }) {
  const caps = decisionCapabilities(option.driver);
  const supported = QUESTION_ORDER.filter((type) => caps.questionTypes.includes(type));
  const missing = QUESTION_ORDER.filter((type) => !caps.questionTypes.includes(type));
  const rateLimits = rateLimitLabel(option.metadata);
  if (!option.attached) {
    return (
      <div className="flex flex-col gap-1.5 rounded-md border p-2">
        <span className="font-mono text-[11px]">{option.label}</span>
        <p className="text-[11px] text-destructive leading-snug">
          Pinned model is not attached as a decision model. Attach it with kind Decision or switch
          to the org decision model.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-md border p-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="secondary" className="h-5 rounded-sm px-1.5 font-normal text-[10px]">
          {resolved ? 'resolved' : 'pinned'}
        </Badge>
        <span className="font-mono text-[11px]">{option.label}</span>
        {!option.enabled ? (
          <Badge variant="destructive" className="h-5 rounded-sm px-1.5 text-[10px]">
            provider disabled
          </Badge>
        ) : null}
      </div>
      {caps.mechanism === 'none' ? (
        <p className="text-[11px] text-destructive leading-snug">
          {option.driver} has no decision transport. Use an OpenRouter or Alibaba/Qwen provider.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {supported.map((type) => (
            <Badge key={type} variant="outline" className="h-5 rounded-sm px-1.5 text-[10px]">
              {type}
            </Badge>
          ))}
          {missing.length > 0 ? (
            <span className="text-[10px] text-muted-foreground">
              no {missing.join(', ')} on this transport
            </span>
          ) : null}
        </div>
      )}
      <p className="text-[11px] text-muted-foreground leading-snug">
        {TRANSPORT_LABELS[caps.mechanism] ?? caps.mechanism} · up to {caps.maxQuestionsPerRequest}{' '}
        questions per request ·{' '}
        {caps.imageState ? 'image state supported' : 'text and JSON state only'}
      </p>
      <p className="text-[11px] text-muted-foreground leading-snug">
        {rateLimits === undefined
          ? 'No rate limits on the model record.'
          : `Model rate limits: ${rateLimits}.`}
      </p>
      {caps.mechanism === 'typesafe' && option.apiUrl === null ? (
        <p className="text-[11px] text-destructive leading-snug">
          Bailian needs the workspace gateway in the provider API URL: {BAILIAN_URL_FORMAT}
        </p>
      ) : null}
    </div>
  );
}

export function DecisionPackSettings({
  config,
  onChange,
}: {
  config: PackConfig;
  onChange: (next: PackConfig) => void;
}) {
  const orgId = getActiveOrgId() ?? '';
  const providers = useQuery(providersQuery(orgId)).data ?? [];
  const memoryStatus = useQuery({ ...memoryStatusQuery(orgId), enabled: orgId !== '' });
  const spec = config.spec ?? {};
  const installed = optionsOf(providers);
  const pinned = pinnedOption(spec);
  const resolvedOption = optionOf(
    installed,
    memoryStatus.data?.decision?.provider,
    memoryStatus.data?.decision?.model,
  );
  const inspected = pinned
    ? (optionOf(installed, pinned.provider, pinned.model) ?? pinned)
    : resolvedOption;
  function select(value: string) {
    if (value === ORG_DEFAULT) {
      const nextSpec = { ...spec };
      delete nextSpec.provider;
      delete nextSpec.model;
      onChange({ spec: nextSpec });
      return;
    }
    const option = installed.find((item) => item.value === value);
    if (option === undefined) {
      return;
    }
    onChange({ spec: { ...spec, provider: option.provider, model: option.model } });
  }
  return (
    <FieldGroup className="gap-2">
      <Field>
        <FieldLabel htmlFor="pack-decision-model">Decision model</FieldLabel>
        <Select
          value={pinned?.value ?? ORG_DEFAULT}
          onValueChange={(value) => {
            if (value !== null) {
              select(value);
            }
          }}
        >
          <SelectTrigger id="pack-decision-model" size="sm" className="w-full">
            <SelectValue>
              {(value) =>
                typeof value === 'string' && value !== ORG_DEFAULT
                  ? (installed.find((option) => option.value === value)?.label ?? value)
                  : 'Org decision model'
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ORG_DEFAULT}>
              Org decision model
              <Badge variant="secondary" className="h-4 rounded-sm px-1.5 font-normal text-[10px]">
                default
              </Badge>
            </SelectItem>
            {installed.map((option) => (
              <SelectItem key={option.value} value={option.value} disabled={!option.enabled}>
                {option.label}
                {option.enabled ? null : ' — provider disabled'}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription className="text-[11px] leading-snug">
          The default follows Settings → Memory: the pinned decision model, otherwise the first
          attached one. Pinning here overrides it for this agent.
        </FieldDescription>
      </Field>
      {inspected ? (
        <Capabilities option={inspected} resolved={pinned === null} />
      ) : (
        <FieldDescription className="text-[11px] text-destructive leading-snug">
          No decision model is attached. Add a model with kind Decision on the Providers page, or
          pin one in Settings → Memory.
        </FieldDescription>
      )}
      <FieldDescription className="text-[11px] leading-snug">
        `decide` parameters are the model itself: type, transport, rate limits and price live on the
        model record; this form only pins which model answers.
      </FieldDescription>
    </FieldGroup>
  );
}
