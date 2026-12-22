import type { GraphRoute, Node } from 'harnesys';
import { PlusIcon, XIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import { fieldHelp } from '../model/agent-graph-help';
import type { GraphIssue } from '../model/agent-graph-issues';
import { GraphInput } from './agent-graph-input';
import { IssueList } from './agent-graph-issue-list';

type RouteNode = Extract<Node, { type: 'control:route' }>;
const ROUTE_KEY_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;
export function RouteNodeFields({
  node,
  onChange,
  fieldIssues,
}: {
  node: RouteNode;
  onChange: (node: Node) => void;
  fieldIssues: (field: string) => GraphIssue[];
}) {
  const routes = node.routes ?? [];
  const withRoutes = (next: GraphRoute[]): Node => ({ ...node, routes: next });
  const patchRoute = (index: number, patch: Partial<GraphRoute>) =>
    onChange(withRoutes(routes.map((item, i) => (i === index ? { ...item, ...patch } : item))));
  return (
    <>
      <Field>
        <FieldLabel htmlFor="graph-route-prompt">Instruction</FieldLabel>
        <GraphInput
          id="graph-route-prompt"
          value={node.prompt ?? ''}
          placeholder="optional"
          onChange={(event) => {
            const value = event.target.value;
            onChange(value === '' ? { ...node, prompt: undefined } : { ...node, prompt: value });
          }}
        />
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp('control:route', 'prompt')}
        </FieldDescription>
      </Field>
      <FieldGroup className="gap-1.5">
        <FieldLabel className="text-[11px]">Routes</FieldLabel>
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp('control:route', 'routes')}
        </FieldDescription>
        {routes.map((route, index) => (
          <div key={index} className="flex flex-col gap-1 rounded-md border border-border/60 p-1.5">
            <div className="flex items-center gap-1">
              <Input
                aria-label={`Route ${index + 1} key`}
                value={route.key}
                placeholder="key"
                title={fieldHelp('control:route', 'route.key')}
                className={`h-7 flex-1 font-mono text-[11px] ${
                  ROUTE_KEY_RE.test(route.key) ? '' : 'border-destructive'
                }`}
                onChange={(event) => patchRoute(index, { key: event.target.value })}
              />
              <Input
                aria-label={`Route ${index + 1} label`}
                value={route.label ?? ''}
                placeholder="Label"
                title={fieldHelp('control:route', 'route.label')}
                className="h-7 w-20 text-[11px]"
                onChange={(event) => patchRoute(index, { label: event.target.value || undefined })}
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7 shrink-0"
                aria-label={`Remove route ${route.key}`}
                onClick={() => onChange(withRoutes(routes.filter((_, i) => i !== index)))}
              >
                <XIcon className="size-3.5" />
              </Button>
            </div>
            <Input
              aria-label={`Route ${index + 1} description`}
              value={route.description ?? ''}
              placeholder="When to pick this route"
              title={fieldHelp('control:route', 'route.description')}
              className="h-7 text-[11px]"
              onChange={(event) =>
                patchRoute(index, { description: event.target.value || undefined })
              }
            />
          </div>
        ))}
        <IssueList issues={fieldIssues('routes')} />
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="h-6 w-fit"
          onClick={() =>
            onChange(withRoutes([...routes, { key: `route-${routes.length + 1}`, label: '' }]))
          }
        >
          <PlusIcon /> Add route
        </Button>
      </FieldGroup>
      <Field>
        <FieldLabel htmlFor="graph-route-min-confidence">Min confidence</FieldLabel>
        <GraphInput
          id="graph-route-min-confidence"
          inputMode="decimal"
          value={node.minConfidence !== undefined ? String(node.minConfidence) : ''}
          placeholder="optional, 0 to 1"
          onChange={(event) => {
            const raw = event.target.value.trim();
            const parsed = raw === '' ? undefined : Number(raw);
            onChange({
              ...node,
              minConfidence:
                parsed !== undefined && Number.isFinite(parsed) && parsed >= 0 && parsed <= 1
                  ? parsed
                  : undefined,
            });
          }}
        />
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp('control:route', 'minConfidence')}
        </FieldDescription>
        <IssueList issues={fieldIssues('minConfidence')} />
      </Field>
      <Field>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor="graph-route-on-error">Fallback on error</FieldLabel>
          <Switch
            id="graph-route-on-error"
            checked={node.onError === 'default'}
            onCheckedChange={(checked) => {
              const { onError: _dropped, ...rest } = node;
              onChange(checked ? { ...rest, onError: 'default' } : rest);
            }}
          />
        </div>
        <FieldDescription className="text-[10px] leading-snug">
          {fieldHelp('control:route', 'onError')}
        </FieldDescription>
        <IssueList issues={fieldIssues('onError')} />
      </Field>
    </>
  );
}
