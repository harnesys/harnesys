import { type MouseEvent as ReactMouseEvent, useRef, useState } from 'react';
import type { IdeSplitNode, IdeTab } from '@/features/ide';
import {
  firstGroupOfLayout,
  lastGroupOfLayout,
  useIdeGroup,
  useIdeStore,
  useIdeTabs,
} from '@/features/ide';
import { cn } from '@/shared/lib/utils';
import { Resizer } from '@/shared/ui/resizer';
import { IdeTabContent } from '@/widgets/ide-content';
import { ideDrag, takeIdeDrag } from '@/widgets/ide-tabs';

/* The modern shell renders one tab bar in the global header, so the group panes
   contain only their content. Splits otherwise keep the same behavior as the
   classic layout. */
export function ModernIdeLayoutView() {
  const layout = useIdeStore((state) => state.workspace.layout);
  if (!layout) {
    return null;
  }
  return (
    <SplitNodeView
      node={layout}
      leadingGroupId={firstGroupOfLayout(layout)}
      trailingGroupId={lastGroupOfLayout(layout)}
    />
  );
}

function SplitNodeView({
  node,
  leadingGroupId,
  trailingGroupId,
}: {
  node: IdeSplitNode;
  leadingGroupId: string;
  trailingGroupId: string;
}) {
  if (node.kind === 'group') {
    return (
      <IdeGroupPane
        groupId={node.groupId}
        leading={node.groupId === leadingGroupId}
        trailing={node.groupId === trailingGroupId}
      />
    );
  }
  return (
    <IdeSplitView node={node} leadingGroupId={leadingGroupId} trailingGroupId={trailingGroupId} />
  );
}

function GroupContent({ tabs, activeTab }: { tabs: IdeTab[]; activeTab: IdeTab | null }) {
  const previewTabs = tabs.filter((tab) => tab.kind === 'preview');
  const activeNonPreview = activeTab && activeTab.kind !== 'preview' ? activeTab : null;
  return (
    <>
      {activeNonPreview && (
        <IdeTabContent tab={activeNonPreview} projectId={activeNonPreview.projectId} />
      )}
      {previewTabs.map((tab) => {
        const active = tab.id === activeTab?.id;
        return (
          <div
            key={tab.id}
            className={active ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}
            aria-hidden={active ? undefined : true}
          >
            <IdeTabContent tab={tab} projectId={tab.projectId} />
          </div>
        );
      })}
      {!activeTab && tabs.length === 0 && (
        <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
          No tab
        </div>
      )}
    </>
  );
}

function IdeSplitView({
  node,
  leadingGroupId,
  trailingGroupId,
}: {
  node: Extract<
    IdeSplitNode,
    {
      kind: 'split';
    }
  >;
  leadingGroupId: string;
  trailingGroupId: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const column = node.orientation === 'column';
  const onResizeStart = (event: ReactMouseEvent) => {
    event.preventDefault();
    const box = ref.current?.getBoundingClientRect();
    if (!box) {
      return;
    }
    setDragging(true);
    const onMove = (move: MouseEvent) => {
      const ratio = column
        ? (move.clientY - box.top) / box.height
        : (move.clientX - box.left) / box.width;
      useIdeStore.getState().setSplitRatio(node.splitId, ratio);
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  return (
    <div
      ref={ref}
      className={cn('flex min-h-0 min-w-0 flex-1', column ? 'flex-col' : 'flex-row')}
      data-testid={`ide-split-${node.splitId}`}
    >
      <div
        className="flex min-h-0 min-w-0 flex-col"
        style={
          column
            ? { height: `${node.ratio * 100}%`, flex: 'none' }
            : { width: `${node.ratio * 100}%`, flex: 'none' }
        }
      >
        <SplitNodeView
          node={node.first}
          leadingGroupId={leadingGroupId}
          trailingGroupId={trailingGroupId}
        />
      </div>
      <Resizer
        label="Resize split"
        testId="ide-split-resize"
        orientation={column ? 'vertical' : 'horizontal'}
        dragging={dragging}
        onResizeStart={onResizeStart}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SplitNodeView
          node={node.second}
          leadingGroupId={leadingGroupId}
          trailingGroupId={trailingGroupId}
        />
      </div>
    </div>
  );
}

function IdeGroupPane({
  groupId,
  leading,
  trailing,
}: {
  groupId: string;
  leading: boolean;
  trailing: boolean;
}) {
  const group = useIdeGroup(groupId);
  const ws = useIdeTabs();
  if (!group) {
    return null;
  }
  const activeTab = ws.tabs.find((t) => t.id === group.activeId) ?? null;
  const groupTabs = group.tabIds
    .map((tabId) => ws.tabs.find((t) => t.id === tabId))
    .filter((tab): tab is IdeTab => tab !== undefined);
  const markActiveGroup = () => {
    const state = useIdeStore.getState().workspace;
    if (state.activeGroupId !== groupId && group.activeId && state.activeId !== group.activeId) {
      useIdeStore.getState().setActive(group.activeId);
    }
  };
  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      data-testid={`ide-group-${groupId}`}
      data-leading={leading ? 'true' : undefined}
      data-trailing={trailing ? 'true' : undefined}
      aria-label={`IDE group ${groupId}`}
      onMouseDownCapture={markActiveGroup}
      onDragOver={(e) => {
        const drag = ideDrag();
        if (!drag) {
          return;
        }
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        const drag = takeIdeDrag();
        if (!drag) {
          return;
        }
        useIdeStore.getState().moveTab(drag.tabId, groupId, null);
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <GroupContent tabs={groupTabs} activeTab={activeTab} />
      </div>
    </section>
  );
}
