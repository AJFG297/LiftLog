import { createSelector, type Dispatch } from '@reduxjs/toolkit';
import { adaptiveBaselineIds } from '@/models/session-models/carry-over';
import type { WorkoutRepository } from '@/services/workout-repository';
import { fetchUpcomingSessions } from '@/store/program';
import type { RootState } from '@/store/store';
import { setAdaptiveHistory } from './index';

const programBaselines = createSelector([(state: RootState) => state.program.savedPrograms], (programs) =>
  Object.values(programs).flatMap((program) =>
    program.sessions.flatMap((routine) => adaptiveBaselineIds(routine.exercises)),
  ),
);

export const watchedBaselines = createSelector(
  [programBaselines, (state: RootState) => state.storedSessions.sessions],
  (programIds, sessions) =>
    [
      ...new Set([
        ...programIds,
        ...Object.values(sessions).flatMap((session) => adaptiveBaselineIds(session.blueprint.exercises)),
      ]),
    ].sort(),
);

// Restore, startup, and commit notifications share one publication order. A caller overtaken
// by another refresh waits for the newer result, including when a restore is reporting completion.
const pending = new WeakMap<WorkoutRepository, Promise<void>>();
export function refreshAdaptiveCache(
  { getState, dispatch }: { getState: () => RootState; dispatch: Dispatch },
  repository: WorkoutRepository,
): Promise<void> {
  const ids = watchedBaselines(getState());
  const read = ids.length ? repository.adaptiveHistory(ids) : Promise.resolve({});
  const run: Promise<void> = read.then((history) => {
    const newest = pending.get(repository);
    if (newest !== run) return newest;
    if (Object.keys(history).length || Object.keys(getState().storedSessions.adaptiveHistory).length) {
      dispatch(setAdaptiveHistory(history));
      dispatch(fetchUpcomingSessions());
    }
  });
  pending.set(repository, run);
  return run;
}
