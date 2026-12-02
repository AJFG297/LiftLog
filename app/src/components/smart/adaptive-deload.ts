import { v4 as uuid } from 'uuid';
import { routineDraftAt, updateRoutineDraft, type RoutineDraftLocation } from './routine-draft';
import { WeightedExerciseBlueprint, type AdaptiveProgression, type SessionBlueprint } from '@/models/blueprint-models';
import {
  adaptiveEligible,
  reconcileAdaptiveBlueprint,
  sharesAdaptiveBaseline,
  suggestedDeloadWeight,
  type AdaptiveAssignment,
} from '@/models/session-models/adaptive-progression';
import { adaptiveEquipmentFor, type CarryOverOptions } from '@/models/session-models/carry-over';
import type { Weight } from '@/models/weight';
import type { RootState } from '@/store';
import { fetchUpcomingSessions, updateProgram } from '@/store/program';

type AdaptiveExercise = WeightedExerciseBlueprint & { adaptiveProgression: AdaptiveProgression };

function matchesAssignment(exercise: unknown, assignment: AdaptiveAssignment): exercise is AdaptiveExercise {
  return (
    exercise instanceof WeightedExerciseBlueprint &&
    exercise.adaptiveProgression?.slotId === assignment.slotId &&
    exercise.adaptiveProgression.baselineId === assignment.baselineId
  );
}

export function deloadWeightFor(
  exercise: WeightedExerciseBlueprint | undefined,
  assignment: AdaptiveAssignment | undefined,
  options: CarryOverOptions,
): Weight | undefined {
  if (
    assignment?.reason !== 'repeatedMiss' ||
    !matchesAssignment(exercise, assignment) ||
    !adaptiveEligible(exercise) ||
    exercise.resistance === 'none'
  )
    return undefined;
  return suggestedDeloadWeight(
    assignment.weight,
    exercise.adaptiveProgression.increment,
    exercise.resistance,
    adaptiveEquipmentFor(exercise, options),
  );
}

type DeloadStore = {
  getState: () => Pick<RootState, 'program'>;
  dispatch: (action: ReturnType<typeof updateProgram> | ReturnType<typeof fetchUpcomingSessions>) => void;
};

export function applyAdaptiveDeload(
  store: DeloadStore,
  location: RoutineDraftLocation,
  routine: SessionBlueprint,
  assignment: AdaptiveAssignment,
  weight: Weight,
): 'saved' | 'draft' | 'openDraft' | undefined {
  if (assignment.reason !== 'repeatedMiss') return undefined;
  const { programId, sessionIndex } = location;
  const saved = store.getState().program.savedPrograms[programId]?.sessions[sessionIndex];
  if (!saved || saved.id !== routine.id) return undefined;
  const index = saved.exercises.findIndex((exercise) => matchesAssignment(exercise, assignment));
  const before = saved.exercises[index];
  if (!matchesAssignment(before, assignment) || !adaptiveEligible(before)) return undefined;
  const easier =
    before.resistance === 'assisted' ? weight.isGreaterThan(assignment.weight) : weight.isLessThan(assignment.weight);
  if (!easier) return undefined;

  function withDeload(exercise: AdaptiveExercise) {
    const config = exercise.adaptiveProgression;
    const after = reconcileAdaptiveBlueprint(
      exercise,
      exercise.with({ adaptiveProgression: { ...config, startingWeight: weight } }),
    );
    // A deload can land on the original starting load. It still needs to discard the old attempts.
    if (after.adaptiveProgression?.baselineId !== config.baselineId) return after;
    return after.with({
      adaptiveProgression: {
        ...config,
        startingWeight: weight,
        baselineId: uuid(),
      },
    });
  }

  const draft = routineDraftAt(location);
  if (draft) {
    const index = draft.routine.exercises.findIndex((exercise) => matchesAssignment(exercise, assignment));
    const candidate = draft.routine.exercises[index];
    if (
      !matchesAssignment(candidate, assignment) ||
      !sharesAdaptiveBaseline(before, candidate) ||
      !candidate.adaptiveProgression.increment.equals(before.adaptiveProgression.increment)
    )
      return 'openDraft';
    updateRoutineDraft(location, (session) => session.withExercise(index, withDeload(candidate)));
    return 'draft';
  }

  store.dispatch(
    updateProgram({
      programId,
      update: (program) =>
        program.withSession(sessionIndex, (session) => session.withExercise(index, withDeload(before))),
    }),
  );
  store.dispatch(fetchUpcomingSessions());
  return 'saved';
}
