import { Fragment } from 'react';
import type { LimitGroup } from '../model/limit-groups';
import { LimitRow } from './limit-row';

export function LimitsTable({
  orgId,
  groups,
  withQueued,
  testId,
}: {
  orgId: string;
  groups: LimitGroup[];
  withQueued: boolean;
  testId: string;
}) {
  const columns = withQueued ? 5 : 4;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-sm" data-testid={testId}>
        <thead>
          <tr className="border-b bg-muted/50 text-left text-muted-foreground text-xs">
            <th className="px-3 py-2 font-medium">Scope</th>
            <th className="px-3 py-2 text-right font-medium">Limit</th>
            <th className="px-3 py-2 text-right font-medium">
              {withQueued ? 'In use' : 'In flight'}
            </th>
            {withQueued ? (
              <th
                className="px-3 py-2 text-right font-medium"
                title="Runs waiting in the organization's waiting queue"
              >
                Org waiting queue
              </th>
            ) : null}
            <th className="px-3 py-2 font-medium">Where to edit</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <Fragment key={group.id}>
              <tr className="border-b bg-muted/20">
                <td
                  colSpan={columns}
                  className="px-3 py-1.5 font-medium text-muted-foreground text-xs"
                >
                  {group.label}
                </td>
              </tr>
              {group.rows.length === 0 ? (
                <tr className="border-b last:border-b-0">
                  <td colSpan={columns} className="px-3 py-2 text-muted-foreground text-xs">
                    {group.emptyText}
                  </td>
                </tr>
              ) : (
                group.rows.map((row) => (
                  <LimitRow
                    key={row.entry.scopeId}
                    orgId={orgId}
                    entry={row.entry}
                    depth={row.depth}
                    withQueued={withQueued}
                  />
                ))
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
