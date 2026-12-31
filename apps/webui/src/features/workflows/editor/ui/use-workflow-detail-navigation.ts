import { useEffect, useState } from 'react';
import { useMatch, useSearchParams } from 'react-router';
import { useDeskStore } from '@/features/desk/model/desk.store';
import type { WorkflowCanvasIssueInput } from '@/features/workflows/common';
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
    const param = searchParams.get('tab');
    if (param === 'graph' || param === 'runs' || param === 'settings') {
      setTabState(detailTabOf(param));
    }
  }, [onDetailRoute, searchParams]);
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
