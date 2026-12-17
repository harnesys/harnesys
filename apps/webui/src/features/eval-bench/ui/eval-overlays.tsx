import { useMatch, useSearchParams } from 'react-router';
import { useOrgId } from '@/shared/config/location';
import { EvalScorecardsDialog } from '../scorecards/ui/eval-scorecards-dialog';
import { EvalPresetsDialog } from '../suites/ui/eval-presets-dialog';
import { EvalSuitesDialog } from '../suites/ui/eval-suites-dialog';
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
  const presetsOpen = panel === 'presets';
  const suitesOpen = panel === 'suites' || Boolean(suiteId);
  const scorecardsOpen = panel === 'scorecards' || Boolean(scorecardId);
  if (!presetsOpen && !suitesOpen && !scorecardsOpen) {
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
      {presetsOpen ? (
        <EvalPresetsDialog orgId={orgId} onClose={closePanels} onOpenSuite={openSuite} />
      ) : null}
      {suitesOpen ? (
        <EvalSuitesDialog
          orgId={orgId}
          suiteId={suiteId}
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
