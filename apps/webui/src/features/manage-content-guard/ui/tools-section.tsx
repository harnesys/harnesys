import type { GuardPolicy, GuardToolMode, OrgTool } from '@harnesys/contracts';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/shared/ui/select';
import { SettingsField, SettingsSection } from '@/shared/ui/settings-kit';
import { Textarea } from '@/shared/ui/textarea';
import { GuardToolsField } from './guard-tools-field';

export function ToolsSection({
  policy,
  update,
  tools,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
  tools: readonly OrgTool[];
}) {
  return (
    <SettingsSection
      label="Tool scope"
      description="Which tool results are screened. Skill bodies follow the Skills toggle above; inbound messages follow their own."
      testId="content-guard-tools"
    >
      <SettingsField
        label="Scope"
        description="All tools, only a listed set, or everything except a listed set."
        testId="content-guard-tools-mode"
      >
        <Select
          value={policy.tools.mode}
          onValueChange={(mode) => update({ tools: { ...policy.tools, mode: toolModeOf(mode) } })}
        >
          <SelectTrigger className="w-56" data-testid="content-guard-tools-mode-select">
            <span>{toolModeLabel(policy.tools.mode)}</span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All tools</SelectItem>
            <SelectItem value="only">Only these tools</SelectItem>
            <SelectItem value="except">All except these tools</SelectItem>
          </SelectContent>
        </Select>
      </SettingsField>
      <SettingsField
        label="Trusted paths"
        description="A result whose target starts with one of these prefixes (file path or URL from the tool call) is not scanned. One prefix per line; keep the list short and specific."
        htmlFor="content-guard-trusted-paths"
        testId="content-guard-trusted-paths"
        className="sm:flex-col"
        wide
      >
        <Textarea
          id="content-guard-trusted-paths"
          rows={4}
          className="w-full font-mono text-xs"
          placeholder="/Users/me/Projects/my-repo&#10;https://docs.my-company.test"
          value={policy.trustedPaths.join('\n')}
          data-testid="content-guard-trusted-paths-input"
          onChange={(event) =>
            update({
              trustedPaths: event.target.value
                .split('\n')
                .map((line) => line.trim())
                .filter((line) => line.length > 0),
            })
          }
        />
      </SettingsField>
      {policy.tools.mode === 'all' ? null : (
        <SettingsField
          label={policy.tools.mode === 'only' ? 'Screened tools' : 'Excluded tools'}
          description={
            policy.tools.mode === 'only'
              ? 'Every other tool result passes without a scan or a finding.'
              : 'A listed tool result passes without a scan or a finding.'
          }
          testId="content-guard-tools-field"
        >
          <GuardToolsField
            testId="content-guard-tools"
            mode={policy.tools.mode}
            names={policy.tools.names}
            tools={tools}
            onChange={(names) => update({ tools: { ...policy.tools, names } })}
          />
        </SettingsField>
      )}
    </SettingsSection>
  );
}

function toolModeOf(value: string | null): GuardToolMode {
  if (value === 'only') {
    return 'only';
  }
  return value === 'except' ? 'except' : 'all';
}

function toolModeLabel(mode: GuardToolMode): string {
  if (mode === 'only') {
    return 'Only these tools';
  }
  return mode === 'except' ? 'All except these tools' : 'All tools';
}
