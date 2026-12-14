import {
  DEFAULT_GUARD_POLICY,
  type GuardPolicy,
  type GuardToolMode,
  type OrgTool,
  type Source,
} from '@harnesys/contracts';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/shared/ui/select';
import { SettingsField, SettingsSection } from '@/shared/ui/settings-kit';
import { GuardToolsField } from './guard-tools-field';
import { TrustedPathsTable } from './trusted-paths-table';

export function ToolsSection({
  policy,
  update,
  tools,
  sources,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
  tools: readonly OrgTool[];
  sources: readonly Source[];
}) {
  return (
    <SettingsSection
      label="Tool scope"
      description="Which tool results are screened. Skill bodies follow the Skills toggle above; inbound messages follow their own."
      testId="content-guard-tools"
    >
      <SettingsField
        label="Scope"
        description="The default screens every tool except the listed metadata and write-status tools. Switching to Only these tools leaves every unlisted tool unscreened."
        testId="content-guard-tools-mode"
      >
        <div className="flex flex-col items-end gap-2">
          <Select
            value={policy.tools.mode}
            onValueChange={(mode) => {
              const next = toolModeOf(mode);
              update({
                tools: {
                  mode: next,
                  names: next === policy.tools.mode ? policy.tools.names : [],
                },
              });
            }}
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
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-testid="content-guard-tools-recommended"
            onClick={() => update({ tools: DEFAULT_GUARD_POLICY.tools })}
          >
            Use recommended scope
          </Button>
        </div>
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
          className="sm:flex-col"
          wide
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
      <SettingsField
        label="Trusted sources"
        description="A tool result whose target starts with a trusted prefix (file path or URL from the tool call) is not screened. The Add source dialog trusts a new source by default; switch any source off here to screen it again."
        testId="content-guard-trusted-paths"
        className="sm:flex-col"
        wide
      >
        <TrustedPathsTable
          paths={policy.trustedPaths}
          sources={sources}
          onChange={(trustedPaths) => update({ trustedPaths })}
        />
      </SettingsField>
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
