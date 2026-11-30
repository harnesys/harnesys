import {
  DEFAULT_SEARXNG_URL,
  WEB_SEARCH_MAX_RESULTS_MAX,
  WEB_SEARCH_MAX_RESULTS_MIN,
  WEB_SEARCH_PROVIDER_NAMES,
  type WebSearchProvider,
  type WebSearchSettings,
} from '@harnesys/contracts';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';

const WEB_SEARCH_ORG_DEFAULT = 'org-default';

export function WebPackSearchOverrides({
  spec,
  orgSearch,
  orgSearchUnavailable = false,
  onChange,
}: {
  spec: Record<string, unknown>;
  orgSearch: WebSearchSettings;
  orgSearchUnavailable?: boolean;
  onChange: (partial: Record<string, unknown>) => void;
}) {
  const providerOverride: WebSearchProvider | null =
    spec.provider === 'searxng' || spec.provider === 'duckduckgo' ? spec.provider : null;
  const provider = providerOverride ?? orgSearch.provider;
  const searxngUrlOverride = typeof spec.searxngUrl === 'string' ? spec.searxngUrl : '';
  const searxngUrlHint =
    orgSearch.searxngUrl.trim() === '' ? DEFAULT_SEARXNG_URL : orgSearch.searxngUrl.trim();
  const maxResultsOverride =
    typeof spec.maxResults === 'number' && Number.isFinite(spec.maxResults)
      ? spec.maxResults
      : null;
  const maxResults = maxResultsOverride ?? orgSearch.maxResults;
  return (
    <>
      <p className="font-medium text-muted-foreground text-xs">Search</p>
      {orgSearchUnavailable ? (
        <p className="text-[11px] text-destructive leading-snug">
          Organization search settings could not be loaded; the labels below show built-in defaults
          and pinned overrides still apply.
        </p>
      ) : null}
      <Field>
        <FieldLabel htmlFor="pack-web-provider">Provider</FieldLabel>
        <Select
          value={providerOverride ?? WEB_SEARCH_ORG_DEFAULT}
          onValueChange={(value) => {
            if (value === WEB_SEARCH_ORG_DEFAULT) {
              onChange({ provider: undefined });
              return;
            }
            if (value === 'duckduckgo' || value === 'searxng') {
              onChange({ provider: value });
            }
          }}
        >
          <SelectTrigger id="pack-web-provider" size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={WEB_SEARCH_ORG_DEFAULT}>
              Organization default ({orgSearch.provider})
              <Badge variant="secondary" className="h-4 rounded-sm px-1.5 font-normal text-[10px]">
                default
              </Badge>
            </SelectItem>
            {WEB_SEARCH_PROVIDER_NAMES.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription className="text-[11px] leading-snug">
          Follows the organization search settings unless pinned here. duckduckgo works without
          setup. searxng needs a self-hosted instance with the JSON API.
        </FieldDescription>
      </Field>
      {provider === 'searxng' && (
        <Field>
          <FieldLabel htmlFor="pack-web-searxng-url">SearXNG URL</FieldLabel>
          <Input
            id="pack-web-searxng-url"
            placeholder={searxngUrlHint}
            value={searxngUrlOverride}
            onChange={(event) => onChange({ searxngUrl: event.target.value })}
          />
          <FieldDescription className="text-[11px] leading-snug">
            Empty follows the organization setting ({searxngUrlHint}).
          </FieldDescription>
        </Field>
      )}
      <Field>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor="pack-web-max-results">Max results</FieldLabel>
          {maxResultsOverride !== null && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[11px] text-muted-foreground"
              onClick={() => onChange({ maxResults: undefined })}
            >
              Use default
            </Button>
          )}
        </div>
        <Input
          id="pack-web-max-results"
          type="number"
          min={String(WEB_SEARCH_MAX_RESULTS_MIN)}
          max={String(WEB_SEARCH_MAX_RESULTS_MAX)}
          value={String(maxResults)}
          onChange={(event) => {
            const raw = event.target.value.trim();
            if (raw === '') {
              return;
            }
            const next = Number(raw);
            if (!Number.isFinite(next)) {
              return;
            }
            onChange({
              maxResults: Math.min(
                WEB_SEARCH_MAX_RESULTS_MAX,
                Math.max(WEB_SEARCH_MAX_RESULTS_MIN, Math.trunc(next)),
              ),
            });
          }}
        />
        <FieldDescription className="text-[11px] leading-snug">
          {maxResultsOverride === null
            ? `Following the organization default (${orgSearch.maxResults}).`
            : `Overrides the organization default (${orgSearch.maxResults}).`}{' '}
          Result cap when the tool call omits `max_results`. Range {WEB_SEARCH_MAX_RESULTS_MIN}–
          {WEB_SEARCH_MAX_RESULTS_MAX}.
        </FieldDescription>
      </Field>
    </>
  );
}
