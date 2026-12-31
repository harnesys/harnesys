import type { CreatePermissionRuleBody, PermissionRuleEffect } from '@harnesys/contracts';
import { fileRulePatternIssue, netHostPatternIssue } from '@harnesys/contracts';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import type { RuleAction } from './rule-paths-section';

type RuleKind = 'fs-path' | 'shell-cmd' | 'net-host';
type RuleScope = 'agent' | 'org';

interface RuleAddDialogProps {
  agentId: string | null;
  isPending: boolean;
  onClose: () => void;
  onSubmit: (body: CreatePermissionRuleBody) => void;
}

const PATTERN_PLACEHOLDERS: Record<RuleKind, string> = {
  'fs-path': '/absolute/path/**',
  'shell-cmd': 'git status',
  'net-host': '*.github.com',
};

export function RuleAddDialog({ agentId, isPending, onClose, onSubmit }: RuleAddDialogProps) {
  const [kind, setKind] = useState<RuleKind>('fs-path');
  const [pattern, setPattern] = useState('');
  const [action, setAction] = useState<RuleAction>('read');
  const [effect, setEffect] = useState<PermissionRuleEffect>('allow');
  const [scope, setScope] = useState<RuleScope>(agentId === null ? 'org' : 'agent');
  const trimmedPattern = pattern.trim();
  const patternIssue = patternIssueOf(kind, trimmedPattern);
  const previewPattern = trimmedPattern === '' ? '—' : trimmedPattern;
  const scopeLabel = scope === 'org' ? 'all agents in org' : 'this agent';
  const preview =
    kind === 'fs-path'
      ? `${previewPattern} · ${action} · ${effect} · ${scopeLabel}`
      : `${previewPattern} · ${effect} · ${scopeLabel}`;

  function submit() {
    if (trimmedPattern === '' || patternIssue !== undefined) {
      return;
    }
    const effectiveAgentId = scope === 'org' ? null : agentId;
    if (kind === 'fs-path') {
      onSubmit({
        agentId: effectiveAgentId,
        kind,
        pattern: trimmedPattern,
        action,
        effect,
      });
      return;
    }
    onSubmit({ agentId: effectiveAgentId, kind, pattern: trimmedPattern, effect });
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <DialogContent layoutKey="agent-rule-add" data-testid="rule-add-dialog">
        <DialogHeader>
          <DialogTitle>Add rule</DialogTitle>
          <DialogDescription>
            Allow or deny one file path, shell command, or network host.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field>
            <FieldLabel>Kind</FieldLabel>
            <ToggleGroup
              variant="segment"
              value={[kind]}
              onValueChange={(next) => {
                const picked = next[0];
                if (picked === 'fs-path' || picked === 'shell-cmd' || picked === 'net-host') {
                  setKind(picked);
                }
              }}
            >
              <ToggleGroupItem value="fs-path">File path</ToggleGroupItem>
              <ToggleGroupItem value="shell-cmd">Shell command</ToggleGroupItem>
              <ToggleGroupItem value="net-host">Network host</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <Field>
            <FieldLabel htmlFor="rule-add-pattern">{patternLabelOf(kind)}</FieldLabel>
            <Input
              id="rule-add-pattern"
              value={pattern}
              onChange={(event) => setPattern(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  submit();
                }
              }}
              placeholder={PATTERN_PLACEHOLDERS[kind]}
              className="font-mono text-xs"
              autoFocus
            />
          </Field>
          {kind === 'fs-path' ? (
            <Field>
              <FieldLabel>Action</FieldLabel>
              <ToggleGroup
                variant="segment"
                value={[action]}
                onValueChange={(next) => {
                  const picked = next[0];
                  if (picked === 'read' || picked === 'edit') {
                    setAction(picked);
                  }
                }}
              >
                <ToggleGroupItem value="read">Read</ToggleGroupItem>
                <ToggleGroupItem value="edit">Edit</ToggleGroupItem>
              </ToggleGroup>
            </Field>
          ) : null}
          <Field>
            <FieldLabel>Scope</FieldLabel>
            <ToggleGroup
              variant="segment"
              value={[scope]}
              onValueChange={(next) => {
                const picked = next[0];
                if (picked === 'agent' || picked === 'org') {
                  setScope(picked);
                }
              }}
            >
              <ToggleGroupItem value="agent" disabled={agentId === null}>
                This agent
              </ToggleGroupItem>
              <ToggleGroupItem value="org">All agents in org</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <Field>
            <FieldLabel>Effect</FieldLabel>
            <ToggleGroup
              variant="segment"
              value={[effect]}
              onValueChange={(next) => {
                const picked = next[0];
                if (picked === 'allow' || picked === 'deny') {
                  setEffect(picked);
                }
              }}
            >
              <ToggleGroupItem value="allow">Allow</ToggleGroupItem>
              <ToggleGroupItem value="deny">Deny</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <p
            className={
              patternIssue === undefined
                ? 'wrap-anywhere rounded-md bg-muted/50 px-2 py-1.5 font-mono text-muted-foreground text-xs'
                : 'wrap-anywhere rounded-md bg-destructive/10 px-2 py-1.5 text-destructive text-xs'
            }
            data-testid="rule-add-preview"
          >
            {patternIssue ?? preview}
          </p>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={trimmedPattern === '' || patternIssue !== undefined || isPending}
            onClick={submit}
            data-testid="rule-add-submit"
          >
            Add rule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function patternIssueOf(kind: RuleKind, pattern: string): string | undefined {
  if (pattern === '') {
    return undefined;
  }
  if (kind === 'fs-path') {
    return fileRulePatternIssue(pattern);
  }
  if (kind === 'net-host') {
    return netHostPatternIssue(pattern);
  }
  return undefined;
}

function patternLabelOf(kind: RuleKind): string {
  if (kind === 'fs-path') {
    return 'File path';
  }
  if (kind === 'net-host') {
    return 'Host';
  }
  return 'Command';
}
