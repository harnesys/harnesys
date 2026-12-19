import { useMatch, useSearchParams } from 'react-router';
import { useOrgId } from '@/shared/config/location';
import { EvalScorecardsDialog } from '../scorecards/ui/eval-scorecards-dialog';
import { EvalSuiteLibraryDialog } from '../suites/ui/eval-suite-library-dialog';
import { EvalNewDialog } from './eval-new-page';

export function EvalOverlays() {
  const orgId = useOrgId() ?? '';
  const newMatch = useMatch('/o/:orgId/evals/new');
  const listMatch = useMatch('/o/:orgId/evals');
  const [searchParams, setSearchParams] = useSearchParams();
  if (!orgId) {
    return null;
  }
  if (newMatch) {
    return <EvalNewDialog orgId={orgId} />;
  }
  if (!listMatch) {
    return null;
  }
  const panel = searchParams.get('panel');
  const suiteId = searchParams.get('suiteId');
  const scorecardId = searchParams.get('scorecardId');
  const libraryOpen = panel === 'presets' || panel === 'suites' || Boolean(suiteId);
  const libraryTab = panel === 'presets' ? 'presets' : 'suites';
  const scorecardsOpen = panel === 'scorecards' || Boolean(scorecardId);
  if (!libraryOpen && !scorecardsOpen) {
    return null;
  }
  const openPanel = (
    nextPanel: 'presets' | 'suites' | 'scorecards',
    extras?: Record<string, string>,
  ) => {
    const next = new URLSearchParams();
    next.set('panel', nextPanel);
    for (const [key, value] of Object.entries(extras ?? {})) {
      next.set(key, value);
    }
    setSearchParams(next);
  };
  const closePanels = () => {
    const next = new URLSearchParams(searchParams);
    for (const key of ['panel', 'suiteId', 'scorecardId', 'agentId', 'suiteKey', 'variantHash']) {
      next.delete(key);
    }
    setSearchParams(next, { replace: true });
  };
  const openSuite = (nextSuiteId: string) => {
    openPanel('suites', { suiteId: nextSuiteId });
  };
  return (
    <>
      {libraryOpen ? (
        <EvalSuiteLibraryDialog
          orgId={orgId}
          tab={libraryTab}
          suiteId={suiteId}
          onTabChange={(nextTab) => openPanel(nextTab)}
          onClose={closePanels}
          onOpenSuite={openSuite}
          onBackToList={() => openPanel('suites')}
        />
      ) : null}
      {scorecardsOpen ? (
        <EvalScorecardsDialog orgId={orgId} onClose={closePanels} onOpenSuite={openSuite} />
      ) : null}
    </>
  );
}
