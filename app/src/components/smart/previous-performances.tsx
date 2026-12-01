import { useWorkoutQuery } from '@/hooks/useWorkoutQuery';
import { ProgressionKey } from '@/models/blueprint-models';
import { findRoutine } from '@/models/routine-identity';
import { RecordedExercise, RecordedWeightedExercise, Session } from '@/models/session-models';
import { previousAdaptivePerformance } from '@/services/workout-repository';
import { useAppSelector } from '@/store';
import { selectActiveProgram, selectLiveRoutineIds } from '@/store/program';
import { createContext, ReactNode, useContext } from 'react';

/** How many earlier performances of a movement a workout screen fetches: "last time" and a few before. */
const PREVIOUS_PERFORMANCES_LIMIT = 10;

/** What a workout's exercises came after, read from the workout tables for one session. */
export interface PreviousPerformances {
  /** An adaptive exercise's issued source, or recent performances of an ordinary movement, newest first. */
  ofExercise(exercise: RecordedExercise): RecordedExercise[];
  /** The latest performance of each lineage before this session, keyed as `latestExercises` is. */
  byLineage: Readonly<Record<ProgressionKey, RecordedExercise | undefined>>;
  /** False until the query has answered: nothing to show rather than "first time". */
  loaded: boolean;
}

const noPerformances: RecordedExercise[] = [];
const PreviousPerformancesContext = createContext<PreviousPerformances | undefined>(undefined);

/**
 * Loads the previous performances of `session`'s movements and lineages once for the screen, so every
 * card, row and sheet under it reads the same answer instead of querying for itself. The session itself
 * is left out: it is not its own previous. Its own writes are ignored, since they can't change the answer;
 * any other workout write re-runs the query.
 */
export function PreviousPerformancesProvider({ session, children }: { session: Session; children: ReactNode }) {
  const program = useAppSelector(selectActiveProgram);
  const liveRoutineIds = useAppSelector(selectLiveRoutineIds);
  const routine = findRoutine(program.sessions, session.blueprint, new Set(liveRoutineIds));
  const movements = [...new Set(session.recordedExercises.map((x) => x.movementKey()))];
  // The lineages the session was built from (see `plannedLineageFor`) can come from the routine rather than
  // the session, when an exercise was swapped mid-workout.
  const progressionKeys = [
    ...new Set([...session.recordedExercises, ...(routine?.exercises ?? [])].map((x) => x.progressionKey())),
  ];
  const sourceIds = session.recordedExercises.flatMap((exercise) =>
    exercise instanceof RecordedWeightedExercise && exercise.adaptiveAssignment?.sourceWorkoutId
      ? [exercise.adaptiveAssignment.sourceWorkoutId]
      : [],
  );
  const result = useWorkoutQuery(
    async (repository) => {
      const [byMovement, latest, adaptive] = await Promise.all([
        repository.previousPerformances(movements, {
          excludeWorkoutId: session.id,
          limit: PREVIOUS_PERFORMANCES_LIMIT,
        }),
        repository.latestPerLineage({ progressionKeys, excludeWorkoutId: session.id }),
        repository.adaptivePrevious(sourceIds, session.id),
      ]);
      return {
        byMovement,
        adaptive,
        byLineage: Object.fromEntries(Object.entries(latest).map(([key, x]) => [key, x.exercise])) as Record<
          ProgressionKey,
          RecordedExercise
        >,
      };
    },
    [session.id, movements.join('\n'), progressionKeys.join('\n'), JSON.stringify(sourceIds)],
    { ignoreWrite: (write) => !write.activeChanged && write.workoutIds.every((id) => id === session.id) },
  );
  const value: PreviousPerformances = {
    ofExercise: (exercise) => {
      if (exercise instanceof RecordedWeightedExercise && exercise.adaptiveAssignment) {
        const previous = previousAdaptivePerformance(exercise, result?.adaptive);
        return previous ? [previous] : noPerformances;
      }
      return result?.byMovement.get(exercise.movementKey()) ?? noPerformances;
    },
    byLineage: result?.byLineage ?? {},
    loaded: result !== undefined,
  };
  return <PreviousPerformancesContext.Provider value={value}>{children}</PreviousPerformancesContext.Provider>;
}

/** The previous performances the nearest {@link PreviousPerformancesProvider} loaded. */
export function usePreviousPerformances(): PreviousPerformances {
  const value = useContext(PreviousPerformancesContext);
  if (!value) {
    throw new Error('usePreviousPerformances must be used under a PreviousPerformancesProvider');
  }
  return value;
}

/**
 * Whether a {@link PreviousPerformancesProvider} is already above: a component that would mount one for
 * its own session (`SessionComponent`) reuses it, so a screen holding several sessions runs one query.
 */
export function useHasPreviousPerformances(): boolean {
  return useContext(PreviousPerformancesContext) !== undefined;
}
