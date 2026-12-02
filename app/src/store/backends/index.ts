import {
  Backend,
  BackendAssignments,
  BackendFeature,
  backendHeaderRecord,
  BackendId,
  backendSupportsFeature,
  backendUrlIsValid,
  builtInBackendId,
  isBackendComplete,
  ResolvedBackendForFeature,
} from '@/models/backend';
import { apiBaseUrl } from '@/services/api-consts';
import { createAction, createSelector, createSlice, PayloadAction } from '@reduxjs/toolkit';

export function createBuiltInBackend(url: string): Backend | undefined {
  if (!backendUrlIsValid(url)) {
    return undefined;
  }
  return { id: builtInBackendId, name: 'Forza', url, kind: 'liftlog', headers: [] };
}

export const builtInBackend = createBuiltInBackend(apiBaseUrl);

interface BackendsState {
  backends: Backend[];
  assignments: BackendAssignments;
  isHydrated: boolean;
}

/** What the exported selectors need off the root state. */
type BackendsRootState = { backends: BackendsState };

const initialState: BackendsState = {
  backends: [],
  assignments: {},
  isHydrated: false,
};

const backendsSlice = createSlice({
  name: 'backends',
  initialState,
  reducers: {
    setBackends(state, action: PayloadAction<Backend[]>) {
      state.backends = action.payload;
    },
    setBackendAssignments(state, action: PayloadAction<BackendAssignments>) {
      state.assignments = action.payload;
    },
    setBackendsHydrated(state, action: PayloadAction<boolean>) {
      state.isHydrated = action.payload;
    },
    putBackend(state, action: PayloadAction<Backend>) {
      const index = state.backends.findIndex((x) => x.id === action.payload.id);
      if (index === -1) {
        state.backends.push(action.payload);
      } else {
        state.backends[index] = action.payload;
      }
    },
    removeBackend(state, action: PayloadAction<BackendId>) {
      state.backends = state.backends.filter((x) => x.id !== action.payload);
      for (const [feature, backendId] of Object.entries(state.assignments)) {
        if (backendId === action.payload) {
          delete state.assignments[feature as BackendFeature];
        }
      }
    },
    setBackendAssignment(state, action: PayloadAction<{ feature: BackendFeature; backendId: BackendId }>) {
      state.assignments[action.payload.feature] = action.payload.backendId;
    },
    clearBackendAssignment(state, action: PayloadAction<BackendFeature>) {
      delete state.assignments[action.payload];
    },
  },
  selectors: {
    selectUserBackends: (state: BackendsState) => state.backends,
    selectBackendAssignments: (state: BackendsState) => state.assignments,
    selectBackendsAreHydrated: (state: BackendsState) => state.isHydrated,
  },
});

export const initializeBackendsStateSlice = createAction('initializeBackendsStateSlice');

/**
 * Repointing the feed destroys the account: identity, followers and follow secrets are issued by the
 * server that holds them, and the protocol has no federation. Handled in `store/feed/effects.ts`.
 */
export const switchFeedBackend = createAction<{ backendId: BackendId }>('switchFeedBackend');

export const {
  setBackends,
  setBackendAssignments,
  setBackendsHydrated,
  putBackend,
  removeBackend,
  setBackendAssignment,
  clearBackendAssignment,
} = backendsSlice.actions;

export const { selectUserBackends, selectBackendAssignments, selectBackendsAreHydrated } = backendsSlice.selectors;

export const selectAllBackends = createSelector(selectUserBackends, (backends): Backend[] => [
  ...(builtInBackend ? [builtInBackend] : []),
  ...backends,
]);

export const selectAllowedBackendsForFeature = createSelector(
  selectAllBackends,
  (_: BackendsRootState, feature: BackendFeature) => feature,
  (backends, feature) =>
    backends.filter((backend) => backendSupportsFeature(backend, feature) && isBackendComplete(backend)),
);

function backendFor(
  backends: Backend[],
  assignments: BackendAssignments,
  feature: BackendFeature,
): Backend | undefined {
  const backend = backends.find((x) => x.id === assignments[feature]);
  return backend && backendSupportsFeature(backend, feature) && isBackendComplete(backend) ? backend : undefined;
}

export const selectAssignedBackendId = createSelector(
  selectBackendAssignments,
  (_: BackendsRootState, feature: BackendFeature) => feature,
  (assignments, feature) => assignments[feature],
);

export function resolveBackendForFeature({
  allBackends,
  assignments,
  isHydrated,
  feature,
}: {
  allBackends: Backend[];
  assignments: BackendAssignments;
  isHydrated: boolean;
  feature: BackendFeature;
}): ResolvedBackendForFeature | undefined {
  const backend = isHydrated ? backendFor(allBackends, assignments, feature) : undefined;
  if (!backend) {
    return undefined;
  }
  return {
    backend,
    url: backend.url,
    headers: backendHeaderRecord(backend),
    isBuiltIn: backend.id === builtInBackendId,
  };
}

/** Which backend serves a feature, or undefined when nothing can serve it yet. */
export const selectBackendForFeature = createSelector(
  selectAllBackends,
  selectBackendAssignments,
  selectBackendsAreHydrated,
  (_: BackendsRootState, feature: BackendFeature) => feature,
  (allBackends, assignments, isHydrated, feature) =>
    resolveBackendForFeature({ allBackends, assignments, isHydrated, feature }),
);

export const backendsReducer = backendsSlice.reducer;
