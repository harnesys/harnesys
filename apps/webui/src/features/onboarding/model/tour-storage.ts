const TOUR_STORAGE_KEY = 'harnesys.tour.v1';

interface TourStoredState {
  completedOrgIds: string[];
}

function loadTourState(): TourStoredState {
  try {
    const raw = localStorage.getItem(TOUR_STORAGE_KEY);
    if (!raw) {
      return { completedOrgIds: [] };
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return { completedOrgIds: [] };
    }
    const ids = (parsed as { completedOrgIds?: unknown }).completedOrgIds;
    return {
      completedOrgIds: Array.isArray(ids)
        ? ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [],
    };
  } catch {
    return { completedOrgIds: [] };
  }
}

function saveTourState(state: TourStoredState): void {
  try {
    localStorage.setItem(TOUR_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

export function hasCompletedTour(orgId: string): boolean {
  return loadTourState().completedOrgIds.includes(orgId);
}

export function completeTour(orgId: string): void {
  const state = loadTourState();
  if (state.completedOrgIds.includes(orgId)) {
    return;
  }
  saveTourState({ completedOrgIds: [...state.completedOrgIds, orgId] });
}
