import type { OrgSkillVersionSummary, SkillProposal } from '@harnesys/contracts';
import { RotateCcwIcon } from 'lucide-react';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { SkillProposalHistory } from './skill-proposal-history';
import { SkillVersionView } from './skill-version-view';

export function SkillEditorHistory({
  orgId,
  name,
  currentVersion,
  versions,
  proposals,
  busy,
  selectedVersion,
  onSelectVersion,
  onRestore,
}: {
  orgId: string;
  name: string;
  currentVersion: number | undefined;
  versions: readonly OrgSkillVersionSummary[];
  proposals: readonly SkillProposal[];
  busy: boolean;
  selectedVersion: number | null;
  onSelectVersion(version: number): void;
  onRestore(version: number): void;
}) {
  return (
    <>
      <SkillProposalHistory proposals={[...proposals]} />
      {versions.length === 0 ? (
        <p className="text-muted-foreground text-xs">No versions yet.</p>
      ) : null}
      <ul className="flex flex-col gap-1.5">
        {[...versions].reverse().map((version) => (
          <li
            key={version.version}
            className="flex items-center gap-2 rounded-lg border px-2.5 py-2"
          >
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-xs">
                v{version.version} · {version.source}
                {version.note ? ` · ${version.note}` : ''}
              </span>
              <span className="truncate font-mono text-[10px] text-muted-foreground">
                {version.author} · {relativeTimeText(version.createdAt)} ·{' '}
                {version.instructionsChars} chars
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onSelectVersion(version.version)}
              data-testid={`skill-version-view-${version.version}`}
            >
              View
            </Button>
            {version.version !== currentVersion ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={busy}
                onClick={() => onRestore(version.version)}
                data-testid={`skill-version-restore-${version.version}`}
              >
                <RotateCcwIcon data-icon="inline-start" />
                Restore
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {selectedVersion !== null ? (
        <SkillVersionView orgId={orgId} name={name} version={selectedVersion} />
      ) : null}
    </>
  );
}
