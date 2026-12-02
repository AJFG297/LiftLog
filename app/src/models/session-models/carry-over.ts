import { openAdaptiveExercise, type AdaptiveEquipment } from './adaptive-progression';
import BigNumber from 'bignumber.js';
import { configuredPlates, platesFor, type PlateSettings } from '@/models/plates';
import { equipmentClassOf } from '@/models/equipment';
import type { ExerciseDescriptor } from '@/models/exercise-models';
import {
  applyEarnedProgression,
  CardioExerciseBlueprint,
  ExerciseBlueprint,
  latestInLineage,
  lineageKeys,
  ProgressionKey,
  WeightedExerciseBlueprint,
} from '@/models/blueprint-models';
import { RecordedCardioExercise, RecordedCardioExerciseSet } from '@/models/session-models/recorded-cardio-exercise';
import type { RecordedExercise } from '@/models/session-models/recorded-exercise';
import { PotentialSet, RecordedWeightedExercise } from '@/models/session-models/recorded-weighted-exercise';
import { type SetKind, setKindHas } from '@/models/session-models/set-kind';
import type { Session } from '@/models/session-models/session';
import { Weight, WeightUnit, type PerUnit } from '@/models/weight';

/** The latest performance of each lineage, keyed by `lineageKeys`, as the store's `latestExercises` is. */
export type LatestByLineage = Readonly<Record<ProgressionKey, RecordedExercise | undefined>>;

/** Finished occurrences keyed by baseline, newest first. */
export type AdaptiveHistory = Record<
  string,
  { workoutId: string; exercise: RecordedWeightedExercise; timeMs?: number | undefined }[]
>;
export const ADAPTIVE_HISTORY_LIMIT = 12;

export function adaptiveBaselineIds(exercises: readonly ExerciseBlueprint[]): string[] {
  return exercises.flatMap((exercise) =>
    exercise instanceof WeightedExerciseBlueprint && exercise.adaptiveProgression
      ? [exercise.adaptiveProgression.baselineId]
      : [],
  );
}

export interface CarryOver extends CarryOverOptions {
  latest: LatestByLineage;
  unit: WeightUnit;
}

export interface CarryOverOptions {
  adaptiveHistory?: AdaptiveHistory;
  nowMs?: number | undefined;
  availablePlates?: PlateSettings;
  barWeight?: PerUnit<number>;
  catalog?: Readonly<Record<string, ExerciseDescriptor>>;
  excludeWorkoutId?: string;
  /** When true, percentage warm-ups recalculate from today's working weight instead of keeping last session's weight. */
  scaleWarmupsWithWorkingWeight?: boolean;
}

export function adaptiveEquipmentFor(
  blueprint: WeightedExerciseBlueprint,
  options: CarryOverOptions,
): AdaptiveEquipment {
  const unit = blueprint.adaptiveProgression?.increment.unit;
  const equipment = equipmentClassOf(options.catalog?.[blueprint.exerciseId]?.equipment ?? null);
  if (
    !unit ||
    unit === 'nil' ||
    equipment !== 'barbell' ||
    blueprint.resistance === 'assisted' ||
    !options.availablePlates
  )
    return {};
  const plates = configuredPlates(options.availablePlates, unit);
  const bar = options.barWeight?.[unit];
  if (!plates || bar === undefined) return {};

  // The keypad defaults are suggestions. Only confirmed plates establish loadable steps.
  return {
    plateSizes: plates,
    loadOrigin: new Weight(bar, unit),
    quantum: plates.length ? new Weight(2 * Math.min(...plates), unit) : undefined,
    canLoad: (weight) =>
      platesFor(
        weight.convertTo(unit).value,
        new BigNumber(bar),
        plates.map((size) => new BigNumber(size)),
      ).kind === 'exact',
  };
}

/**
 * `blueprint` as it opens in a new workout at the place whose lineage is `lineage`: last time's numbers
 * carried onto its sets and moved by any progression rule they earned, with warm-ups carried from last time
 * unless `scaleWarmupsWithWorkingWeight` is enabled (or rebuilt from the plan when there is no prior slot
 * or its planned load changed). Cardio carries incline and resistance. Starting a routine, adding or swapping
 * an exercise and Do again all open exercises through this, so they agree on what "last time" gives.
 */
export function nextRecordedExercise(
  blueprint: WeightedExerciseBlueprint,
  lineage: ProgressionKey,
  latest: LatestByLineage,
  unit: WeightUnit,
  options?: CarryOverOptions,
): RecordedWeightedExercise;
export function nextRecordedExercise(
  blueprint: ExerciseBlueprint,
  lineage: ProgressionKey,
  latest: LatestByLineage,
  unit: WeightUnit,
  options?: CarryOverOptions,
): RecordedExercise;
export function nextRecordedExercise(
  blueprint: ExerciseBlueprint,
  lineage: ProgressionKey,
  latest: LatestByLineage,
  unit: WeightUnit,
  options: CarryOverOptions = {},
): RecordedExercise {
  const lastExercise = latestInLineage(latest, lineage);
  if (blueprint instanceof CardioExerciseBlueprint) {
    const cardioLastExercise = lastExercise instanceof RecordedCardioExercise ? lastExercise : undefined;
    return RecordedCardioExercise.empty(blueprint).with({
      sets: blueprint.sets.map((s, i) =>
        RecordedCardioExerciseSet.empty(s).with({
          incline: cardioLastExercise?.sets[i]?.incline,
          resistance: cardioLastExercise?.sets[i]?.resistance,
        }),
      ),
    });
  }
  const weightedLastExercise = lastExercise instanceof RecordedWeightedExercise ? lastExercise : undefined;
  const config = blueprint.adaptiveProgression;
  if (config) {
    const rows =
      options.adaptiveHistory && Object.hasOwn(options.adaptiveHistory, config.baselineId)
        ? options.adaptiveHistory[config.baselineId]
        : undefined;
    const history = (rows ?? []).filter((row) => row.workoutId !== options.excludeWorkoutId);
    const opened = openAdaptiveExercise(
      blueprint,
      history.map((row) => row.exercise),
      unit,
      adaptiveEquipmentFor(blueprint, options),
      history.map((row) => row.workoutId),
      {
        attemptTimesMs: history.map((row) => row.timeMs),
        nowMs: options.nowMs,
        fallbackStartWeight:
          weightedLastExercise?.blueprint.resistance === blueprint.resistance
            ? weightedLastExercise.bestSet?.weight
            : undefined,
      },
    );
    if (opened) {
      const previous = history.find((row) => row.exercise.adaptiveAssignment?.slotId === config.slotId)?.exercise;
      const withWarmups =
        previous && !options.scaleWarmupsWithWorkingWeight ? opened.withWarmupsCarriedFrom(previous, unit) : opened;
      const seen = new Map<SetKind, number>();
      return withWarmups.withAllSets((slot) => {
        if (setKindHas(slot.kind, 'countsTowardsProgression')) return slot;
        const occurrence = seen.get(slot.kind) ?? 0;
        seen.set(slot.kind, occurrence + 1);
        const sameKind =
          previous?.potentialSets.filter((s) => s.kind === slot.kind)[occurrence] ??
          weightedLastExercise?.potentialSets.filter((s) => s.kind === slot.kind)[occurrence];
        return (
          sameKind?.carriedInto(slot.kind, { planTarget: slot.target, repsAreProgressed: false, fallbackUnit: unit }) ??
          slot
        );
      });
    }
  }
  const newExercise = weightedLastExercise
    ? weightedLastExercise.carriedInto(blueprint, unit)
    : new RecordedWeightedExercise(
        blueprint,
        blueprint.plannedSets.map((s) =>
          PotentialSet.of({ weight: new Weight(0, unit), target: s.reps, kind: s.kind }),
        ),
        undefined,
      );
  const progressed = weightedLastExercise
    ? applyEarnedProgression(blueprint.progression, newExercise, weightedLastExercise)
    : newExercise;
  // Built after progression so any percentage warm-up resolving from the plan sees today's working weight.
  return weightedLastExercise && !options.scaleWarmupsWithWorkingWeight
    ? progressed.withWarmupsCarriedFrom(weightedLastExercise, unit)
    : progressed.withWarmupsFromPlan(unit);
}

/**
 * The workout with the exercise at `index` replaced by a different exercise planned as `blueprint`, opened
 * on what it carries over at that place, as an add would. Sets already logged stay as they were.
 */
export function sessionWithExerciseReplaced(
  session: Session,
  index: number,
  blueprint: ExerciseBlueprint,
  { latest, unit, ...options }: CarryOver,
): Session {
  const current = session.recordedExercises[index];
  if (!current) {
    return session;
  }
  if (
    current.blueprint.movementKey() !== blueprint.movementKey() &&
    current.blueprint instanceof WeightedExerciseBlueprint &&
    blueprint instanceof WeightedExerciseBlueprint &&
    blueprint.adaptiveProgression &&
    blueprint.adaptiveProgression.slotId === current.blueprint.adaptiveProgression?.slotId
  ) {
    blueprint = blueprint.with({ adaptiveProgression: undefined });
  }
  const lineage = lineageKeys(session.blueprint.exercises.with(index, blueprint))[index]!;
  return session.withExercise(
    index,
    keepingLogged(current, nextRecordedExercise(blueprint, lineage, latest, unit, options)),
  );
}

/**
 * The exercise editor's edit of the exercise at `index`. Picking another exercise by name, or turning it
 * weighted or cardio, makes it a different movement, which opens as a swap does
 * ({@link sessionWithExerciseReplaced}); any other edit keeps today's numbers (`Session.withEditedExercise`).
 */
export function sessionWithExerciseEdited(
  session: Session,
  index: number,
  blueprint: ExerciseBlueprint,
  carryOver: CarryOver,
): Session {
  const current = session.recordedExercises[index];
  if (!current || current.blueprint.movementKey() !== blueprint.movementKey()) {
    return sessionWithExerciseReplaced(session, index, blueprint, carryOver);
  }
  return session.withEditedExercise(index, blueprint, carryOver.unit === 'pounds');
}

function keepingLogged(current: RecordedExercise, opened: RecordedExercise): RecordedExercise {
  if (current instanceof RecordedWeightedExercise && opened instanceof RecordedWeightedExercise) {
    const differentMovement = current.movementKey() !== opened.movementKey();
    const keep = (was: readonly PotentialSet[]) => (slot: PotentialSet, i: number) => {
      const logged = was[i];
      if (!logged?.set) return slot;
      return differentMovement && logged.plannedSetId ? logged.with({ plannedSetId: undefined }) : logged;
    };
    return opened.with({
      potentialSets: opened.potentialSets.map(keep(current.potentialSets)),
      warmupSets: opened.warmupSets.map(keep(current.warmupSets)),
      notes: current.notes,
    });
  }
  if (current instanceof RecordedCardioExercise && opened instanceof RecordedCardioExercise) {
    return opened.with({
      sets: opened.sets.map((set, i) => {
        const was = current.sets[i];
        return was?.completionDateTime || was?.currentBlockStartTime ? was : set;
      }),
      notes: current.notes,
    });
  }
  return opened;
}
