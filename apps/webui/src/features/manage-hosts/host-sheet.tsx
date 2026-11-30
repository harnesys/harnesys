import type { HostView } from '@harnesys/contracts';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { RowChip } from '@/shared/ui/capability-rows';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { StatusDot } from '@/shared/ui/status-dot';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { DoctorPanel } from './doctor-panel';
import { FleetTab } from './fleet-tab';
import type { HostCardHandlers } from './host-card-handlers';
import { HostSheetOverview } from './host-sheet-overview';
import { HostSheetSources } from './host-sheet-sources';
import type { HostSheetTab } from './host-sheet-tab';
import { nodeDotTone, nodeStatusKind } from './host-status';
import { openHostTrustDialog } from './host-trust-dialog';

interface HostSheetProps {
  orgId: string;
  host: HostView | null;
  tab: HostSheetTab;
  busy: boolean;
  localNodeId: string | null;
  onTabChange: (tab: HostSheetTab) => void;
  onClose: () => void;
  handlers: HostCardHandlers;
}

export function HostSheet({
  orgId,
  host,
  tab,
  busy,
  localNodeId,
  onTabChange,
  onClose,
  handlers,
}: HostSheetProps) {
  const navigate = useNavigate();
  const [doctorRefresh, setDoctorRefresh] = useState(0);

  return (
    <Sheet open={host !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent className="w-full sm:max-w-md" data-testid="host-sheet">
        {host ? (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">
                {host.name}
                {host.node ? (
                  <StatusDot
                    tone={nodeDotTone(nodeStatusKind(host.node.status))}
                    label={host.node.status}
                  />
                ) : null}
              </SheetTitle>
              <SheetDescription>
                {host.description || 'No description.'}
                <span className="mt-1 flex flex-wrap gap-1">
                  {host.connection ? <RowChip>ssh</RowChip> : null}
                  {host.node || host.fleet !== 'none' ? (
                    <RowChip tone={host.fleet === 'linked' ? 'ok' : 'neutral'}>Fleet node</RowChip>
                  ) : null}
                  {host.tunnel ? <RowChip tone="info">Tunnel</RowChip> : null}
                </span>
              </SheetDescription>
            </SheetHeader>

            <Tabs
              value={tab}
              onValueChange={(value) => {
                if (
                  value === 'overview' ||
                  value === 'doctor' ||
                  value === 'fleet' ||
                  value === 'sources'
                ) {
                  onTabChange(value);
                }
              }}
              key={host.id}
              className="min-h-0 flex-1 gap-3 px-4"
            >
              <TabsList className="w-full">
                <TabsTrigger value="overview" className="flex-1">
                  Overview
                </TabsTrigger>
                <TabsTrigger value="doctor" className="flex-1" data-testid="host-sheet-doctor-tab">
                  Doctor
                </TabsTrigger>
                <TabsTrigger value="fleet" className="flex-1" data-testid="host-sheet-fleet-tab">
                  Fleet
                </TabsTrigger>
                <TabsTrigger
                  value="sources"
                  className="flex-1"
                  data-testid="host-sheet-sources-tab"
                >
                  Sources
                </TabsTrigger>
              </TabsList>
              <TabsContent value="overview" className="min-h-0 flex-1 overflow-y-auto">
                <HostSheetOverview
                  host={host}
                  busy={busy}
                  localNodeId={localNodeId}
                  handlers={handlers}
                />
              </TabsContent>
              <TabsContent value="doctor" className="min-h-0 flex-1 overflow-y-auto">
                <DoctorPanel
                  key={`${host.id}:${doctorRefresh}`}
                  orgId={orgId}
                  host={host}
                  onEdit={() => handlers.onEdit(host)}
                  onTrust={() => {
                    void openHostTrustDialog({ orgId, host }).then((trusted) => {
                      if (trusted) {
                        setDoctorRefresh((value) => value + 1);
                      }
                    });
                  }}
                  onOpenVault={() => {
                    onClose();
                    void navigate(studioPath.settings(orgId, 'secrets'));
                  }}
                />
              </TabsContent>
              <TabsContent value="fleet" className="min-h-0 flex-1 overflow-y-auto">
                <FleetTab orgId={orgId} host={host} busy={busy} handlers={handlers} />
              </TabsContent>
              <TabsContent value="sources" className="min-h-0 flex-1 overflow-y-auto">
                <HostSheetSources orgId={orgId} host={host} />
              </TabsContent>
            </Tabs>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
