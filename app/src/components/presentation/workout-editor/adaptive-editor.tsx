import type { AdaptiveEditorProps } from './adaptive-form';
import { useWorkoutQuery } from '@/hooks/useWorkoutQuery';
import { RecordedWeightedExercise, type Session } from '@/models/session-models';
import { validAdaptiveLoad } from '@/models/session-models/adaptive-progression';

export function useAdaptiveSuggestion({
  suggestionRoutine: routine,
  exercise,
  unit,
}: Omit<Pick<AdaptiveEditorProps, 'exercise' | 'suggestionRoutine' | 'unit'>, 'exercise'> & {
  exercise?: AdaptiveEditorProps['exercise'];
}) {
  return useWorkoutQuery(
    async (repo) => {
      if (!routine?.id || !exercise) return undefined;
      const [session] = await repo.latestNamed(routine.name, 1, { routineId: routine.id });
      const weight = suggestedStartingLoad(session, routine.id, exercise);
      return weight &&
        validAdaptiveLoad(weight, unit, {
          allowZero: exercise.resistance === 'bodyweight' || exercise.resistance === 'assisted',
        })
        ? weight
        : undefined;
    },
    [routine?.name, routine?.id, exercise?.exerciseId, exercise?.resistance, unit],
  );
}

export function suggestedStartingLoad(
  session: Session | undefined,
  routineId: string,
  exercise: AdaptiveEditorProps['exercise'],
) {
  if (session?.blueprint.id !== routineId) return undefined;
  const matches = session.recordedExercises.filter((e) => e.blueprint.exerciseId === exercise.exerciseId);
  const match = matches[0];
  if (
    matches.length !== 1 ||
    !(match instanceof RecordedWeightedExercise) ||
    match.blueprint.resistance !== exercise.resistance
  )
    return undefined;
  const best = match.bestSet;
  return best?.set ? best.weight : undefined;
}
