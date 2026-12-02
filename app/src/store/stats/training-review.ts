import {
  SessionBlueprint,
  WeightedExerciseBlueprint,
  type RepsTarget,
  type ProgramBlueprint,
} from '@/models/blueprint-models';
import {
  adaptiveCountedSets,
  adaptiveEligible,
  qualifyingAdaptiveReps,
  sameAdaptivePrescription,
  type AdaptiveAssignment,
} from '@/models/session-models/adaptive-progression';
import type { Session } from '@/models/session-models';
import type { Weight } from '@/models/weight';
import type { LocalDate } from '@js-joda/core';
import type { WorkoutPoint } from './progress-history';

export interface TrainingAttempt {
  routineId: string;
  assignment: AdaptiveAssignment;
  exerciseId: string;
  reps: number[] | undefined;
}

export function trainingAttempts(session: Session): TrainingAttempt[] {
  const routineId = session.blueprint.id;
  if (!routineId) return [];
  return session.recordedExercises.flatMap((exercise) => {
    if (exercise.type !== 'RecordedWeightedExercise' || !exercise.hasLoggedAdaptiveSet) return [];
    const a = exercise.adaptiveAssignment;
    if (!a) return [];
    const complete = qualifyingAdaptiveReps(exercise) !== undefined;
    return [
      {
        routineId,
        assignment: a,
        exerciseId: exercise.blueprint.exerciseId,
        reps: complete
          ? a.plannedSetIds.map((id) => exercise.potentialSets.find((s) => s.plannedSetId === id)!.set!.repsCompleted)
          : undefined,
      },
    ];
  });
}

export interface VolumeEdit {
  routineId: string;
  slotId: string;
  baselineId: string;
  fromSets: number;
  load: Weight;
}

export function previewVolumeEdit(routine: SessionBlueprint, edit: VolumeEdit): SessionBlueprint {
  if (routine.id !== edit.routineId || !Number.isInteger(edit.fromSets) || edit.fromSets <= 1) return routine;
  const index = routine.exercises.findIndex(
    (e) =>
      e.type === 'WeightedExerciseBlueprint' &&
      e.adaptiveProgression?.slotId === edit.slotId &&
      e.adaptiveProgression.baselineId === edit.baselineId,
  );
  const exercise = routine.exercises[index];
  if (!(exercise instanceof WeightedExerciseBlueprint)) return routine;
  const countedSets = adaptiveCountedSets(exercise.plannedSets);
  if (countedSets.length !== edit.fromSets) return routine;
  const config = exercise.adaptiveProgression;
  if (!config || !edit.load.value.isFinite() || !edit.load.value.gt(0) || edit.load.unit === 'nil') return routine;
  const lastCountedIndex = exercise.plannedSets.lastIndexOf(countedSets[edit.fromSets - 1]!);
  return routine.withExercise(
    index,
    exercise.with({
      plannedSets: exercise.plannedSets.filter((_, i) => i !== lastCountedIndex),
      adaptiveProgression: { ...config, startingWeight: edit.load },
    }),
  );
}

export interface ReviewedLift {
  kind: 'miss' | 'gain' | 'hold';
  edit: VolumeEdit;
  exercise: WeightedExerciseBlueprint;
  sessionIndex: number;
  routineName: string;
  before: number[];
  after: number[];
  beforeDate: LocalDate;
  afterDate: LocalDate;
  target: RepsTarget;
}

export function trainingReview(
  program: ProgramBlueprint | undefined,
  workouts: readonly WorkoutPoint[],
  since: LocalDate,
) {
  const recent = new Map<string, { attempt: TrainingAttempt; date: LocalDate; workoutId: string }[]>();
  for (const workout of workouts) {
    if (workout.date.isBefore(since)) continue;
    for (const attempt of workout.trainingAttempts ?? []) {
      const pair = recent.get(attempt.assignment.slotId) ?? [];
      if (pair.length === 2) pair.shift();
      pair.push({ attempt, date: workout.date, workoutId: workout.workoutId });
      recent.set(attempt.assignment.slotId, pair);
    }
  }
  let enabled = false;
  const lifts: ReviewedLift[] = [];
  program?.sessions.forEach((routine, sessionIndex) => {
    if (!routine.id) return;
    for (const exercise of routine.exercises) {
      if (!(exercise instanceof WeightedExerciseBlueprint) || !exercise.adaptiveProgression) continue;
      if (!adaptiveEligible(exercise)) continue;
      enabled = true;
      const { slotId, baselineId } = exercise.adaptiveProgression;
      const [older, newer] = recent.get(slotId) ?? [];
      if (!older || !newer || older.workoutId === newer.workoutId) continue;
      const a = older.attempt;
      const b = newer.attempt;
      const assignment = b.assignment;
      const countedSets = adaptiveCountedSets(exercise.plannedSets);
      if (
        !a.reps ||
        !b.reps ||
        !sameAdaptivePrescription(a.assignment, assignment) ||
        assignment.baselineId !== baselineId ||
        assignment.targetRir !== exercise.adaptiveProgression.targetRir ||
        [a, b].some((x) => x.routineId !== routine.id || x.exerciseId !== exercise.exerciseId) ||
        assignment.plannedSetIds.length !== countedSets.length ||
        !countedSets.every((s) => s.reps.min === assignment.reps.min && s.reps.max === assignment.reps.max)
      )
        continue;
      const lateMiss = (reps: number[]) =>
        reps.length > 1 &&
        reps.at(-1)! < assignment.reps.min &&
        reps.slice(0, -1).every((r) => r >= assignment.reps.min);
      const total = (reps: number[]) => reps.reduce((sum, r) => sum + r, 0);
      lifts.push({
        kind: lateMiss(a.reps) && lateMiss(b.reps) ? 'miss' : total(b.reps) > total(a.reps) ? 'gain' : 'hold',
        edit: {
          routineId: routine.id,
          slotId,
          baselineId,
          fromSets: countedSets.length,
          load: assignment.weight,
        },
        exercise,
        sessionIndex,
        routineName: routine.name,
        before: a.reps,
        after: b.reps,
        beforeDate: older.date,
        afterDate: newer.date,
        target: assignment.reps,
      });
    }
  });
  return { enabled, lifts };
}
