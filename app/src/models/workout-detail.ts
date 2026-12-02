import { adaptiveCountedSets, reconcileAdaptiveBlueprint } from '@/models/session-models/adaptive-progression';
import { MovementKey, PlannedWarmupSet, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { PotentialSet, RecordedWeightedExercise, Session } from '@/models/session-models';
import { Rpe } from '@/models/session-models/rpe';
import { LetteredSetKind, setKindHas } from '@/models/session-models/set-kind';
import { Weight } from '@/models/weight';
import { calculateOneRepMax } from '@/store/stats/calculate-stats';
import { SessionRecord } from '@/store/stats/personal-records';

/**
 * A past workout's structure as a new routine: its exercises as they ended up that day, including any
 * added, removed or edited during it, under `name`. The notes stay, since they describe the routine.
 * A warm-up logged at a weight of its own is planned at that weight (see {@link warmupAsDone}).
 */
export function routineFromSession(session: Session, name: string): SessionBlueprint {
  return session.blueprint.with({
    name,
    exercises: session.blueprint.exercises.map((planned, index) => {
      const recorded = session.recordedExercises[index];
      return planned instanceof WeightedExerciseBlueprint && recorded instanceof RecordedWeightedExercise
        ? planned.with({ warmupSets: planned.warmupSets.map((warmup, i) => warmupAsDone(recorded, warmup, i)) })
        : planned;
    }),
  });
}

/**
 * A past workout's structure to do again: {@link routineFromSession}'s, with every set's rep target and
 * kind as that workout had them, a target changed for that day only included. Save as routine leaves
 * those to the plan, since a target changed during a workout is not a change to the routine.
 */
export function repeatBlueprint(session: Session): SessionBlueprint {
  const routine = routineFromSession(session, session.blueprint.name);
  return routine.with({
    exercises: routine.exercises.map((planned, index) => {
      const recorded = session.recordedExercises[index];
      if (!(planned instanceof WeightedExerciseBlueprint) || !(recorded instanceof RecordedWeightedExercise)) {
        return planned;
      }
      const issued = recorded.adaptiveAssignment;
      const countedSets = adaptiveCountedSets(planned.plannedSets);
      // Workout edits also update the session blueprint. The assignment still describes the sets at opening.
      const original = issued
        ? planned.with({
            plannedSets: issued.plannedSetIds.map((id, i) => {
              const workingIds = issued.plannedWorkingSetIds;
              const legacyKind = countedSets[i]?.kind ?? 'working';
              const issuedKind = workingIds?.includes(id) ? 'working' : 'failure';
              return { reps: issued.reps, kind: workingIds ? issuedKind : legacyKind };
            }),
          })
        : planned;
      return reconcileAdaptiveBlueprint(
        original,
        planned.with({
          plannedSets: recorded.potentialSets.map((slot, i) => ({
            reps: slot.target,
            kind:
              slot.kind === 'warmup' || (slot.kind === 'failure' && recorded.isAssignedWorkingSet(i))
                ? 'working'
                : slot.kind,
          })),
        }),
      );
    }),
  });
}

/**
 * The warm-up at `index` as it was done. Editing a warm-up's weight during a workout leaves the plan alone,
 * so a set turned warm-up keeps the weight it had when it was turned, and a warm-up planned without a load
 * has none. One logged at another weight than the plan gives it takes that weight. A percentage stays a
 * percentage, because it follows the working weight wherever that goes next time.
 */
function warmupAsDone(exercise: RecordedWeightedExercise, planned: PlannedWarmupSet, index: number): PlannedWarmupSet {
  const slot = exercise.warmupSets[index];
  if (!slot?.set || !exercise.tracksResistance || planned.load?.type === 'percent') {
    return planned;
  }
  const unit = slot.weight.unit === 'pounds' ? 'pounds' : 'kilograms';
  if (slot.weight.equals(exercise.warmupSlotFor(planned, unit).weight, true)) {
    return planned;
  }
  return {
    reps: planned.reps,
    load: slot.weight.value.isZero() ? undefined : { type: 'absolute', weight: slot.weight },
  };
}

/** `name` if the plan has no routine called that yet, otherwise the first free "name 2", "name 3" and so on. */
export function uniqueRoutineName(name: string, existing: readonly string[]): string {
  if (!existing.includes(name)) {
    return name;
  }
  let counter = 2;
  while (existing.includes(`${name} ${counter}`)) {
    counter += 1;
  }
  return `${name} ${counter}`;
}

/** A set's label: working sets are numbered among themselves, the other kinds show their letter. */
export type DetailSetLabel = { kind: 'working'; number: number } | { kind: LetteredSetKind };

/** One logged set in a past workout's table. */
export interface DetailSetRow {
  /** Stable within the exercise: the list and the index in it. */
  key: string;
  label: DetailSetLabel;
  /** The entered load, including the positive counterweight for an assisted set. */
  weight: Weight;
  reps: number;
  partialReps?: number;
  /** As rated during the workout. Warm-ups aren't rated. */
  rpe: Rpe | undefined;
  /** Undefined where a set can't set a record (warm-up, drop, myo) or the exercise carries no load. */
  oneRepMax: Weight | undefined;
  /** The set that set this workout's record for the movement. */
  pr: boolean;
}

/**
 * The logged sets of each exercise in `session`, index for index with `recordedExercises` (a cardio
 * exercise gets `undefined`). Warm-ups come first, as on the workout screen. `records` are the workout's
 * records from `sessionRecords`; each is tagged on the first set that reaches it, so an exercise done
 * twice in one workout tags its record once.
 */
export function sessionSetRows(session: Session, records: readonly SessionRecord[]): (DetailSetRow[] | undefined)[] {
  const claimed = new Set<MovementKey>();
  return session.recordedExercises.map((exercise) =>
    exercise instanceof RecordedWeightedExercise ? setRows(exercise, session.bodyweight, records, claimed) : undefined,
  );
}

function setRows(
  exercise: RecordedWeightedExercise,
  bodyweight: Weight | undefined,
  records: readonly SessionRecord[],
  claimed: Set<MovementKey>,
): DetailSetRow[] {
  const key = exercise.movementKey();
  const record = records.find((r) => r.key === key);
  const rows: DetailSetRow[] = [];

  exercise.warmupSets.forEach((slot, index) => {
    if (slot.set) {
      rows.push({
        key: `warmup-${index}`,
        label: { kind: 'warmup' },
        weight: slot.weight,
        reps: slot.set.repsCompleted,
        partialReps: slot.loggedPartialReps,
        rpe: undefined,
        oneRepMax: undefined,
        pr: false,
      });
    }
  });

  let working = 0;
  exercise.potentialSets.forEach((slot, index) => {
    if (slot.kind === 'working') {
      working += 1;
    }
    if (!slot.set) {
      return;
    }
    const countsTowardsPrs = setKindHas(slot.kind, 'countsTowardsPrs') && slot.set.repsCompleted > 0;
    const oneRepMax =
      exercise.tracksResistance && countsTowardsPrs
        ? calculateOneRepMax(slot, exercise.effectiveWeight(slot, bodyweight))
        : undefined;
    const pr = !!record && countsTowardsPrs && !claimed.has(key) && reachesRecord(slot, oneRepMax, record);
    if (pr) {
      claimed.add(key);
    }
    rows.push({
      key: `working-${index}`,
      label: slot.kind === 'working' ? { kind: 'working', number: working } : { kind: slot.kind },
      weight: slot.weight,
      reps: slot.set.repsCompleted,
      partialReps: slot.loggedPartialReps,
      rpe: slot.rpe,
      oneRepMax,
      pr,
    });
  });

  return rows;
}

function reachesRecord(slot: PotentialSet, oneRepMax: Weight | undefined, record: SessionRecord): boolean {
  if (record.kind === 'heaviestWeight') {
    return slot.weight.equals(record.weight, true) && slot.set?.repsCompleted === record.reps;
  }
  return !!oneRepMax && oneRepMax.equals(record.oneRepMax, true);
}
