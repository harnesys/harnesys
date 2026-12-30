import type { OrgSkillVersion } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getOrgSkillVersion } from '@/shared/api/org-skills';
import { LineDiffView } from '@/shared/ui/line-diff-view';

export function SkillVersionView({
  orgId,
  name,
  version,
}: {
  orgId: string;
  name: string;
  version: number;
}) {
  const currentQuery = useQuery({
    queryKey: ['orgs', orgId, 'skills', 'version', name, version] as const,
    queryFn: () => getOrgSkillVersion(orgId, name, version),
  });
  const previousQuery = useQuery({
    queryKey: ['orgs', orgId, 'skills', 'version', name, version - 1] as const,
    queryFn: () => getOrgSkillVersion(orgId, name, version - 1),
    enabled: version > 1,
    retry: false,
  });
  const current = currentQuery.data?.version;
  const previous = version > 1 ? previousQuery.data?.version : undefined;
  const changes = useMemo(() => {
    if (!current) {
      return [];
    }
    return diffVersion(previous, current);
  }, [current, previous]);
  if (!current) {
    return (
      <p className="text-muted-foreground text-xs">
        {currentQuery.isError ? 'Version could not be loaded.' : 'Loading version…'}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-2.5" data-testid="skill-version-diff">
      <div className="text-muted-foreground text-xs">
        Diff v{previous?.version ?? 0} → v{current.version}
      </div>
      {changes.length === 0 ? <p className="text-muted-foreground text-xs">No changes.</p> : null}
      {changes.map((change) => (
        <div key={change.label} className="flex flex-col gap-1">
          <span className="font-medium text-[11px]">{change.label}</span>
          <LineDiffView before={change.before} after={change.after} className="max-h-56" />
        </div>
      ))}
    </div>
  );
}

function diffVersion(
  previous: OrgSkillVersion | undefined,
  current: OrgSkillVersion,
): { label: string; before: string; after: string }[] {
  const changes: { label: string; before: string; after: string }[] = [];
  const before = previous ?? {
    description: '',
    whenToUse: '',
    instructions: '',
    files: [],
  };
  if (before.description !== current.description) {
    changes.push({ label: 'Description', before: before.description, after: current.description });
  }
  if ((before.whenToUse ?? '') !== (current.whenToUse ?? '')) {
    changes.push({
      label: 'When to use',
      before: before.whenToUse ?? '',
      after: current.whenToUse ?? '',
    });
  }
  if (before.instructions !== current.instructions) {
    changes.push({
      label: 'Instructions',
      before: before.instructions,
      after: current.instructions,
    });
  }
  const beforeFiles = new Map(before.files.map((file) => [file.path, file.content]));
  const afterFiles = new Map(current.files.map((file) => [file.path, file.content]));
  for (const path of [...new Set([...beforeFiles.keys(), ...afterFiles.keys()])].sort()) {
    const left = beforeFiles.get(path) ?? '';
    const right = afterFiles.get(path) ?? '';
    if (left !== right) {
      changes.push({ label: `File ${path}`, before: left, after: right });
    }
  }
  return changes;
}
