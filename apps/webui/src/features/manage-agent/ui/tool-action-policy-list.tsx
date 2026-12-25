import type { PermissionMap } from 'harnesys';
import { WrenchIcon, ZapIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { Input } from '@/shared/ui/input';
import {
  setToolActionPolicy,
  setToolPolicy,
  type ToolActionInfo,
  toolActionPolicyRows,
  toolPolicyState,
} from '../model/agent-tool-actions';
import { ToolPolicyToggle } from './tool-policy-toggle';

export interface ToolActionPolicyListProps {
  tools: ReadonlyArray<{ name: string } & ToolActionInfo>;
  permissions: PermissionMap | null | undefined;
  disabled?: boolean;
  testIdPrefix?: string;
  onChange: (nextPermissions: PermissionMap) => void;
}

export function ToolActionPolicyList({
  tools,
  permissions,
  disabled = false,
  testIdPrefix = 'mode',
  onChange,
}: ToolActionPolicyListProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  if (tools.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2" data-testid={`${testIdPrefix}-action-policies`}>
      {tools.map((tool) => {
        const toolPolicy = toolPolicyState({
          toolName: tool.name,
          permissions,
          defaultGate: tool.defaultGate,
        });
        const rows = toolActionPolicyRows({
          toolName: tool.name,
          actions: tool.actions,
          permissions,
          defaultGate: tool.defaultGate,
          dynamic: tool.dynamicActions,
        });
        const hasActions = tool.actions.length > 0 || tool.dynamicActions;
        const draft = drafts[tool.name] ?? '';
        const addAction = () => {
          const action = draft.trim();
          if (disabled || action === '') {
            return;
          }
          onChange(setToolActionPolicy(permissions, tool.name, action, 'ask'));
          setDrafts((current) => ({ ...current, [tool.name]: '' }));
        };
        return (
          <div
            key={tool.name}
            className="rounded-md border border-border/60 px-2 py-1.5"
            data-testid={`${testIdPrefix}-tool-actions-${tool.name}`}
          >
            <div
              className="flex min-w-0 flex-wrap items-center gap-2"
              data-testid={`${testIdPrefix}-tool-policy-${tool.name}`}
              data-policy={toolPolicy.derived ? 'derived' : 'explicit'}
            >
              <span className="flex min-w-0 flex-1 items-center">
                <span
                  className="inline-flex min-w-0 items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] leading-4"
                  title={toolPolicy.policyKey}
                >
                  <WrenchIcon
                    aria-hidden="true"
                    className="size-3 shrink-0 text-muted-foreground"
                  />
                  <span className="min-w-0 truncate">{tool.name}</span>
                </span>
              </span>
              {toolPolicy.derived ? <RowChip tone="neutral">default</RowChip> : null}
              <ToolPolicyToggle
                value={toolPolicy.effective}
                disabled={disabled}
                testId={(gate) => `${testIdPrefix}-tool-policy-${tool.name}-${gate}`}
                onChange={(gate) => onChange(setToolPolicy(permissions, tool.name, gate))}
              />
            </div>
            {hasActions ? (
              <div className="flex flex-col gap-0.5 pt-1 pl-1">
                {rows.length === 0 && tool.dynamicActions ? (
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    No explicit action policies. Add an action name to gate it.
                  </p>
                ) : null}
                {rows.map((action) => (
                  <div
                    key={action.name}
                    className="flex min-w-0 flex-wrap items-center gap-2"
                    data-testid={`${testIdPrefix}-action-${tool.name}-${action.name}`}
                    data-policy={action.derived ? 'derived' : 'explicit'}
                  >
                    <span className="flex min-w-0 flex-1 items-center">
                      <span
                        className="inline-flex min-w-0 items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] leading-4"
                        title={action.policyKey}
                      >
                        <ZapIcon
                          aria-hidden="true"
                          className="size-3 shrink-0 text-muted-foreground"
                        />
                        <span className="min-w-0 truncate">{action.name}</span>
                      </span>
                    </span>
                    {action.derived ? <RowChip tone="neutral">default</RowChip> : null}
                    <ToolPolicyToggle
                      value={action.effective}
                      disabled={disabled}
                      testId={(gate) =>
                        `${testIdPrefix}-action-${tool.name}-${action.name}-${gate}`
                      }
                      onChange={(gate) =>
                        onChange(setToolActionPolicy(permissions, tool.name, action.name, gate))
                      }
                    />
                  </div>
                ))}
                {tool.dynamicActions ? (
                  <form
                    className="flex flex-wrap items-center gap-1.5 pt-1"
                    onSubmit={(event) => {
                      event.preventDefault();
                      addAction();
                    }}
                  >
                    <Input
                      className="h-7 max-w-[180px] font-mono text-[11px]"
                      placeholder="Action name"
                      aria-label={`Action name for ${tool.name}`}
                      value={draft}
                      disabled={disabled}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [tool.name]: event.target.value,
                        }))
                      }
                      data-testid={`${testIdPrefix}-action-add-input-${tool.name}`}
                    />
                    <Button
                      type="submit"
                      size="xs"
                      variant="outline"
                      disabled={disabled || draft.trim() === ''}
                      data-testid={`${testIdPrefix}-action-add-button-${tool.name}`}
                    >
                      Add
                    </Button>
                  </form>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
