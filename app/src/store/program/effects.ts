import { applyHistoryImport, reconcileHistoryMerge } from '@/store/history-import-actions';
import { BuiltInPrograms } from '@/models/built-in-programs';
import { RemoteData } from '@/models/remote';
import { ProgramBlueprint } from '@/models/blueprint-models';
import { AddEffectFn } from '@/store/store';
import {
  fetchUpcomingSessions,
  initializeProgramStateSlice,
  linkPlanExercises,
  savePlan,
  selectActiveProgram,
  setActivePlan,
  setIsHydrated,
  setSavedPlans,
  setUpcomingSessions,
} from '@/store/program';
import { setAvailablePlates, setBarWeight } from '@/store/settings';
import { uuid } from '@/utils/uuid';
import { AsyncStream } from 'data-async-iterators';
import { selectLatestExercises, upsertExercises } from '../stored-sessions';
import { createExerciseResolver } from '@/store/stored-sessions/exercise-resolver';
import { programsSchema } from '@/db/schema';
import { toLocalDateJSON } from '@/models/storage/versions/latest';
import { programBlueprintMigrations } from '@/models/storage/versions/migrations';
import { LocalDate } from '@js-joda/core';
import { toRecord } from '@/utils/reduce';

const builtInProgramsStorageKey = 'hasSavedDefaultPlans2';
export function applyProgramEffects(addEffect: AddEffectFn) {
  addEffect(
    initializeProgramStateSlice,
    async (_, { getState, cancelActiveListeners, dispatch, extra: { keyValueStore, logger, db, programWriter } }) => {
      const start = performance.now();
      cancelActiveListeners();

      let activePlanId: string | undefined;
      const dbPrograms = await db.select().from(programsSchema);
      const programs = (dbPrograms.length ? dbPrograms : [getEmptyInitialProgram()]).reduce(
        toRecord(
          (x) => x.id,
          (row) => {
            if (row.active) {
              activePlanId = row.id;
            }
            return ProgramBlueprint.fromJSON(programBlueprintMigrations.migrate(row.payload));
          },
        ),
        {},
      );
      dispatch(setSavedPlans(programs));

      if (!(await keyValueStore.getItem(builtInProgramsStorageKey))) {
        for (const [id, program] of Object.entries(BuiltInPrograms)) {
          if (id in getState().program.savedPrograms) {
            continue;
          }
          dispatch(savePlan({ programId: id, programBlueprint: program }));
          dispatch(linkPlanExercises({ programId: id }));
        }
        await programWriter.flush();
        await keyValueStore.setItem(builtInProgramsStorageKey, 'true');
      }
      if (!activePlanId || !getState().program.savedPrograms[activePlanId]) {
        activePlanId = Object.keys(getState().program.savedPrograms)[0]!;
      }

      dispatch(setActivePlan({ activePlanId }));

      dispatch(setIsHydrated(true));
      const end = performance.now();
      logger.info(`initializeProgramStateSlice effect took ${(end - start).toFixed(2)} ms`);
    },
  );

  addEffect(linkPlanExercises, async ({ payload: { programId } }, api) => {
    const resolver = await createExerciseResolver(api, api.extra.logger);
    // Read after the wait, so an edit made meanwhile is linked rather than overwritten.
    const program = api.getState().program.savedPrograms[programId];
    if (!program) {
      return;
    }
    const linked = resolver.linkProgram(program);
    if (Object.keys(resolver.stubs).length) {
      api.dispatch(upsertExercises(resolver.stubs));
    }
    if (!linked.equals(program)) {
      api.dispatch(savePlan({ programId, programBlueprint: linked }));
    }
  });

  // Persist after changes
  addEffect(undefined, async (action, { stateBeforeReduce, stateAfterReduce, extra: { programWriter, logger } }) => {
    if (applyHistoryImport.match(action) || reconcileHistoryMerge.match(action)) return;
    const start = performance.now();
    const shouldPersist =
      stateAfterReduce.program.isHydrated &&
      (stateAfterReduce.program.activePlanId !== stateBeforeReduce.program.activePlanId ||
        stateAfterReduce.program.savedPrograms !== stateBeforeReduce.program.savedPrograms);
    if (shouldPersist) {
      try {
        await programWriter.flush();
      } catch (error) {
        logger.error('Failed to persist program state', error);
      }
      const end = performance.now();
      logger.info(`Persist program state effect took ${(end - start).toFixed(2)} ms`);
    }
  });

  addEffect([setAvailablePlates, setBarWeight], (_, { dispatch, getState }) => {
    if (getState().program.isHydrated) dispatch(fetchUpcomingSessions());
  });

  addEffect(
    fetchUpcomingSessions,
    async (_, { signal, cancelActiveListeners, dispatch, getState, extra: { sessionService, logger } }) => {
      const start = performance.now();
      cancelActiveListeners();
      await yieldToEventLoop();

      const state = getState();
      const sessionBlueprints = selectActiveProgram(state).sessions;
      const numberOfUpcomingSessions = sessionBlueprints.length;

      if (signal.aborted) {
        return;
      }
      await yieldToEventLoop();

      const sessions = await AsyncStream.from(
        sessionService.getUpcomingSessions(sessionBlueprints, selectLatestExercises(state)),
      )
        .takeWhile(() => !signal.aborted)
        .take(numberOfUpcomingSessions)
        .toArray();
      if (!signal.aborted) dispatch(setUpcomingSessions(RemoteData.success(sessions)));
      const end = performance.now();
      logger.info(`fetchUpcomingSessions effect took ${(end - start).toFixed(2)} ms`);
    },
  );
}
// Helper function to yield control back to the event loop
const yieldToEventLoop = () => new Promise((resolve) => setTimeout(resolve, 5));

function getEmptyInitialProgram(): typeof programsSchema.$inferSelect {
  return {
    id: uuid(),
    active: true,
    payload: {
      version: 3,
      lastEdited: toLocalDateJSON(LocalDate.now()),
      name: 'My Plan',
      sessions: [],
    },
  };
}
