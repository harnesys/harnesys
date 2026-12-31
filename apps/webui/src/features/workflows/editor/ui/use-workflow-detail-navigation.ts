import { useEffect, useState } from 'react';
import { useMatch, useSearchParams } from 'react-router';
import { useDeskStore } from '@/features/desk/model/desk.store';
import type { WorkflowCanvasIssueInput, WorkflowDrillStep } from '@/features/workflows/common';
import { type DetailTab, detailTabOf } from './workflow-detail-helpers';

export function useWorkflowDetailNavigation(orgId: string, workflowId: string) {
  const [searchParams, setSearchParams] = useSearchParams();
  const match = useMatch('/o/:orgId/workflows/:workflowId');
  const onDetailRoute =
    match !== null && match.params.orgId === orgId && match.params.workflowId === workflowId;
  const [tab, setTabState] = useState<DetailTab>(() =>
    detailTabOf(searchParams.get('tab') ?? 'graph'),
  );
  const [focusRequest, setFocusRequest] = useState<WorkflowCanvasIssueInput | null>(null);
  const [overviewRequest, setOverviewRequest] = useState(0);
  useEffect(() => {
    if (!onDetailRoute) {
      return;
    }
    const nodeParam = searchParams.get('node');
    if (nodeParam !== null && nodeParam.length > 0) {
      const rawDrill = searchParams.get('drill');
      let drillPath: WorkflowDrillStep[] = [];
      if (rawDrill !== null && rawDrill.length > 0) {
        try {
          const parsed = JSON.parse(rawDrill) as unknown;
          if (Array.isArray(parsed)) {
            drillPath = parsed.filter(
              (entry): entry is WorkflowDrillStep =>
                typeof entry === 'object' &&
                entry !== null &&
                typeof (entry as { nodeId?: unknown }).nodeId === 'string' &&
                ((entry as { branchId?: unknown }).branchId === undefined ||
                  typeof (entry as { branchId?: unknown }).branchId === 'string'),
            );
          }
        } catch {
          drillPath = [];
        }
      }
      setTabState('graph');
      useDeskStore.getState().setInspectorOpen(true);
      setFocusRequest({ nodeId: nodeParam, drillPath, message: 'Focus selected node' });
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current);
          params.delete('node');
          params.delete('drill');
          params.delete('tab');
          return params;
        },
        { replace: true },
      );
      return;
    }
    const param = searchParams.get('tab');
    if (param === 'graph' || param === 'runs' || param === 'settings') {
      setTabState(detailTabOf(param));
    }
  }, [onDetailRoute, searchParams, setSearchParams]);
  const changeTab = (next: DetailTab) => {
    setTabState(next);
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        if (next === 'graph') {
          params.delete('tab');
        } else {
          params.set('tab', next);
        }
        return params;
      },
      { replace: true },
    );
  };
  const openIssueInGraph = (issue: WorkflowCanvasIssueInput) => {
    useDeskStore.getState().setInspectorOpen(true);
    setFocusRequest(issue);
    changeTab('graph');
  };
  const openValidationOverview = () => {
    useDeskStore.getState().setInspectorOpen(true);
    if (tab !== 'graph') {
      changeTab('graph');
    }
    setOverviewRequest((current) => current + 1);
  };
  return {
    tab,
    changeTab,
    focusRequest,
    setFocusRequest,
    overviewRequest,
    setOverviewRequest,
    openIssueInGraph,
    openValidationOverview,
  };
}
