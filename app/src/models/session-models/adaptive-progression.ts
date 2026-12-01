import {
  type AdaptiveProgression,
  plannedSetsEqual,
  repsTargetsEqual,
  uniformTarget,
  type WeightedExerciseBlueprint,
} from '@/models/blueprint-models';
import { type AdaptiveAssignment, PotentialSet, RecordedWeightedExercise } from './recorded-weighted-exercise';
import { Weight, type WeightUnit } from '@/models/weight';
import { isPositiveEntry, MAX_DECIMAL_DIGITS } from '@/models/number-entry';
import { uuid } from '@/utils/uuid';

export type { AdaptiveAssignment } from './recorded-weighted-exercise';

export function createAdaptiveProgression(
  startingWeight: Weight,
  increment: Weight,
  targetRir?: number,
): AdaptiveProgression {
  return { slotId: uuid(), baselineId: uuid(), startingWeight, increment, targetRir };
}

export function adaptiveEligible(blueprint: WeightedExerciseBlueprint): boolean {
  const reps = uniformTarget(blueprint.plannedSets);
  return (
    blueprint.resistance === 'external' &&
    !!reps &&
    Number.isSafeInteger(reps.min) &&
    Number.isSafeInteger(reps.max) &&
    reps.min > 0 &&
    reps.max >= reps.min &&
    blueprint.plannedSets.every((s) => s.kind === 'working' || s.kind === 'failure')
  );
}

export function copyAdaptiveBlueprint(blueprint: WeightedExerciseBlueprint): WeightedExerciseBlueprint {
  const config = blueprint.adaptiveProgression;
  return config
    ? blueprint.with({
        adaptiveProgression: createAdaptiveProgression(config.startingWeight, config.increment, config.targetRir),
      })
    : blueprint;
}

// Resolving a legacy name to a catalog ID can change its key without changing the movement.
function changedAdaptiveMovement(before: WeightedExerciseBlueprint, after: WeightedExerciseBlueprint): boolean {
  return before.isLinked === after.isLinked && before.movementKey() !== after.movementKey();
}

export function reconcileAdaptiveBlueprint(
  before: WeightedExerciseBlueprint,
  after: WeightedExerciseBlueprint,
): WeightedExerciseBlueprint {
  const previous = before.adaptiveProgression;
  const config = after.adaptiveProgression;
  if (!config) return after;
  if (!adaptiveEligible(after)) return after.with({ adaptiveProgression: undefined });
  if (!previous || previous.slotId !== config.slotId) return after;
  if (changedAdaptiveMovement(before, after)) return copyAdaptiveBlueprint(after);
  if (previous.baselineId !== config.baselineId) return after;
  if (sharesAdaptiveBaseline(before, after)) return after;
  return after.with({ adaptiveProgression: { ...config, baselineId: uuid() } });
}

export function sharesAdaptiveBaseline(before: WeightedExerciseBlueprint, after: WeightedExerciseBlueprint): boolean {
  const previous = before.adaptiveProgression;
  const config = after.adaptiveProgression;
  return (
    !!previous &&
    !!config &&
    previous.slotId === config.slotId &&
    previous.baselineId === config.baselineId &&
    !changedAdaptiveMovement(before, after) &&
    before.resistance === after.resistance &&
    plannedSetsEqual(before.plannedSets, after.plannedSets) &&
    sameLoad(previous.startingWeight, config.startingWeight) &&
    previous.targetRir === config.targetRir
  );
}

function sameLoad(left: Weight, right: Weight): boolean {
  if (left.unit === 'nil' || right.unit === 'nil') return false;
  if (left.unit === right.unit) return left.equals(right);
  // Copying a logged load into another unit rounds it to the pad's two decimal places.
  return (
    left.convertTo(right.unit).value.decimalPlaces(2).eq(right.value.decimalPlaces(2)) ||
    right.convertTo(left.unit).value.decimalPlaces(2).eq(left.value.decimalPlaces(2))
  );
}

export function sameAdaptivePrescription(left: AdaptiveAssignment, right: AdaptiveAssignment): boolean {
  return (
    left.slotId === right.slotId &&
    left.baselineId === right.baselineId &&
    left.plannedSetIds.length === right.plannedSetIds.length &&
    repsTargetsEqual(left.reps, right.reps) &&
    left.targetRir === right.targetRir &&
    sameLoad(left.weight, right.weight)
  );
}

function observe(exercise: RecordedWeightedExercise, assignment: AdaptiveAssignment) {
  const planned = new Set(assignment.plannedSetIds);
  const seen = new Set<string>();
  const reps: number[] = [];
  const ambiguous = new Set<string>();
  for (const { plannedSetId } of exercise.potentialSets) {
    if (!plannedSetId || !planned.has(plannedSetId)) continue;
    if (seen.has(plannedSetId)) ambiguous.add(plannedSetId);
    seen.add(plannedSetId);
  }
  let attempted = false;
  let differentLoad = false;
  let effortMissing = false;
  let effortConflict = false;
  let effortLow = false;
  for (const slot of exercise.potentialSets) {
    if (!slot.plannedSetId || !planned.has(slot.plannedSetId)) continue;
    if (!slot.set || (slot.kind !== 'working' && slot.kind !== 'failure')) continue;
    attempted = true;
    if (ambiguous.has(slot.plannedSetId)) continue;
    reps.push(slot.set.repsCompleted);
    if (!sameLoad(slot.weight, assignment.weight)) differentLoad = true;
    if (assignment.targetRir === undefined) continue;
    const rpe = slot.loggedRpe;
    const failure = slot.kind === 'failure' && assignment.plannedWorkingSetIds?.includes(slot.plannedSetId);
    if (failure && rpe !== undefined && rpe !== 10) effortConflict = true;
    const rir = failure ? 0 : rpe === undefined ? undefined : 10 - rpe;
    if (rir === undefined) effortMissing = true;
    else if (rir < assignment.targetRir) effortLow = true;
  }
  const complete = reps.length > 0 && reps.length === assignment.plannedSetIds.length;
  return {
    assignment,
    attempted,
    reps,
    differentLoad,
    complete,
    effortMissing,
    effortConflict,
    effortLow,
    belowFloor: reps.some((n) => n < assignment.reps.min),
    atCeiling: reps.filter((n) => n >= assignment.reps.max).length,
  };
}

export function qualifyingAdaptiveReps(exercise: RecordedWeightedExercise): number | undefined {
  if (!exercise.adaptiveAssignment) return undefined;
  const result = observe(exercise, exercise.adaptiveAssignment);
  return result.complete && !result.differentLoad ? result.reps.reduce((a, b) => a + b, 0) : undefined;
}

/** Sparse lookup keys for the transition and its first complete assigned-load outcome. */
export function adaptiveEvidenceKeys(exercise: RecordedWeightedExercise) {
  const assignment = exercise.adaptiveAssignment;
  if (assignment) {
    const result = observe(exercise, assignment);
    if (result.attempted && !result.differentLoad) {
      const load = JSON.stringify(assignment.weight.toJSON());
      return {
        adaptiveJumpLoad: assignment.appliedIncrement ? load : null,
        adaptiveCompleteLoad: result.complete ? load : null,
      };
    }
  }
  return { adaptiveJumpLoad: null, adaptiveCompleteLoad: null };
}

export interface AdaptiveEquipment {
  canLoad?: ((weight: Weight) => boolean) | undefined;
  quantum?: Weight | undefined;
  maximum?: Weight | undefined;
}

type Attempt = ReturnType<typeof observe> & { sourceWorkoutId: string | undefined };

function usableIncrement(step: Weight, quantum: Weight): boolean {
  if (!positiveLoad(quantum)) return false;
  const count = step.convertTo(quantum.unit).value.dividedBy(quantum.value);
  const rounded = count.integerValue();
  return rounded.gt(0) && count.minus(rounded).abs().lt(0.000001);
}

function positiveLoad(weight: Weight): boolean {
  return (weight.unit === 'kilograms' || weight.unit === 'pounds') && isPositiveEntry(weight.value);
}

function entryIn(weight: Weight, unit: WeightUnit): Weight {
  const converted = weight.convertTo(unit);
  return converted === weight ? weight : converted.with({ value: converted.value.decimalPlaces(MAX_DECIMAL_DIGITS) });
}

export function validAdaptiveLoad(weight: Weight, unit: WeightUnit): boolean {
  return positiveLoad(weight) && positiveLoad(entryIn(weight, unit));
}

function nextDecision(
  attempts: Attempt[],
  increment: Weight,
  equipment: AdaptiveEquipment,
  unit: WeightUnit,
): {
  reason: AdaptiveAssignment['reason'];
  appliedIncrement?: Weight;
  weight?: Weight;
} {
  const [last, before] = attempts;
  if (!last) return { reason: 'starting' };
  if (last.differentLoad) return { reason: 'differentLoad' };
  if (!last.complete) return { reason: 'partial' };
  if (
    last.belowFloor &&
    before?.complete &&
    !before.differentLoad &&
    before.belowFloor &&
    sameAdaptivePrescription(last.assignment, before.assignment)
  )
    return { reason: 'repeatedMiss' };
  if (last.belowFloor || last.atCeiling < last.reps.length) return { reason: 'buildReps' };
  if (last.effortConflict) return { reason: 'effortConflict' };
  if (last.effortLow) return { reason: 'effortLow' };
  if (last.effortMissing) return { reason: 'effortMissing' };
  const { quantum, maximum, canLoad } = equipment;
  if (!canLoad && quantum && !usableIncrement(increment, quantum)) return { reason: 'equipmentLimit' };
  // Check size after selecting transitions so a smaller trial supersedes the older misses.
  const recentJumps = attempts
    .filter((a) => !a.differentLoad && a.assignment.appliedIncrement)
    // Parallel or imported attempts can share one issued increase. Count that transition once.
    .filter(
      (jump, index, jumps) =>
        jumps.findIndex((other) => sameLoad(other.assignment.weight, jump.assignment.weight)) === index,
    )
    .slice(0, 2);
  const smaller =
    quantum &&
    positiveLoad(quantum) &&
    increment.isGreaterThan(quantum) &&
    recentJumps.length === 2 &&
    recentJumps.every((jump) => {
      if (!sameLoad(jump.assignment.appliedIncrement!, increment)) return false;
      // A partial log leaves the outcome open until the first complete attempt at the issued load.
      for (let i = attempts.indexOf(jump); i >= 0; i--) {
        const outcome = attempts[i]!;
        if (!sameAdaptivePrescription(jump.assignment, outcome.assignment)) return false;
        if (outcome.complete && !outcome.differentLoad) return outcome.belowFloor;
      }
      return false;
    });
  for (const step of smaller ? [quantum, increment] : [increment]) {
    const proposed = entryIn(last.assignment.weight, step.unit).plus(step);
    if (
      !validAdaptiveLoad(proposed, unit) ||
      !entryIn(proposed, unit).isGreaterThan(entryIn(last.assignment.weight, unit))
    )
      continue;
    if ((maximum && proposed.isGreaterThan(maximum)) || (canLoad && !canLoad(proposed))) continue;
    return { reason: step === increment ? 'increase' : 'smallerIncrease', weight: proposed, appliedIncrement: step };
  }
  return { reason: 'equipmentLimit' };
}

/** History and optional workout IDs are aligned and in descending workout order. */
export function openAdaptiveExercise(
  blueprint: WeightedExerciseBlueprint,
  history: readonly RecordedWeightedExercise[],
  unit: WeightUnit,
  equipment: AdaptiveEquipment = {},
  sourceWorkoutIds: readonly string[] = [],
): RecordedWeightedExercise | undefined {
  const config = blueprint.adaptiveProgression;
  if (
    !config ||
    !adaptiveEligible(blueprint) ||
    !validAdaptiveLoad(config.startingWeight, unit) ||
    !validAdaptiveLoad(config.increment, unit) ||
    !config.slotId ||
    !config.baselineId ||
    (config.targetRir !== undefined &&
      (!Number.isFinite(config.targetRir) || config.targetRir < 0 || config.targetRir > 4))
  )
    return undefined;

  const reps = blueprint.repsTargetForSet(0);
  const attempts = history.flatMap((ex, index) => {
    const assignment = ex.adaptiveAssignment;
    if (
      !assignment ||
      !validAdaptiveLoad(assignment.weight, unit) ||
      assignment.slotId !== config.slotId ||
      assignment.baselineId !== config.baselineId ||
      assignment.plannedSetIds.length !== blueprint.plannedSets.length ||
      !repsTargetsEqual(assignment.reps, reps) ||
      assignment.targetRir !== config.targetRir
    )
      return [];
    const result = observe(ex, assignment);
    return result.attempted ? [{ ...result, sourceWorkoutId: sourceWorkoutIds[index] }] : [];
  });
  const last = attempts[0];
  const decision = nextDecision(attempts, config.increment, equipment, unit);
  const priorWeight = last?.assignment.weight ?? config.startingWeight;
  const weight = decision.weight ?? priorWeight;
  const plannedSetIds = blueprint.plannedSets.map((_, i) => config.baselineId + '/' + i);
  const adaptiveAssignment: AdaptiveAssignment = {
    ...decision,
    slotId: config.slotId,
    baselineId: config.baselineId,
    targetRir: config.targetRir,
    reps,
    plannedSetIds,
    plannedWorkingSetIds: plannedSetIds.filter((_, i) => blueprint.plannedSets[i]!.kind === 'working'),
    weight,
    sourceWorkoutId: last?.sourceWorkoutId,
    previousReps: last?.reps ?? [],
    logged: last?.reps.length ?? 0,
    atCeiling: last?.atCeiling ?? 0,
  };
  return new RecordedWeightedExercise(
    blueprint,
    blueprint.plannedSets.map((set, index) =>
      PotentialSet.of({
        weight: entryIn(weight, unit),
        target: set.reps,
        kind: set.kind,
        plannedSetId: plannedSetIds[index],
      }),
    ),
    undefined,
    [],
    adaptiveAssignment,
  ).withWarmupsFromPlan(unit);
}
