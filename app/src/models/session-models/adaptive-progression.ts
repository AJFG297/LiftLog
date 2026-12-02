import {
  type AdaptiveProgression,
  type PlannedSet,
  plannedSetsEqual,
  type Resistance,
  repsTargetsEqual,
  uniformTarget,
  type WeightedExerciseBlueprint,
} from '@/models/blueprint-models';
import { type AdaptiveAssignment, PotentialSet, RecordedWeightedExercise } from './recorded-weighted-exercise';
import { setKindHas } from './set-kind';
import { Weight, type WeightUnit } from '@/models/weight';
import BigNumber from 'bignumber.js';
import { plateIncrementGrid } from '@/models/plates';
import { isPositiveEntry, MAX_DECIMAL_DIGITS, MAX_WHOLE_DIGITS } from '@/models/number-entry';
import { uuid } from '@/utils/uuid';

export type { AdaptiveAssignment } from './recorded-weighted-exercise';

export function createAdaptiveProgression(
  startingWeight: Weight | undefined,
  increment: Weight,
  targetRir?: number,
): AdaptiveProgression {
  return { slotId: uuid(), baselineId: uuid(), startingWeight, increment, targetRir };
}

export function adaptiveCountedSets(plannedSets: readonly PlannedSet[]): PlannedSet[] {
  return plannedSets.filter((s) => setKindHas(s.kind, 'countsTowardsProgression'));
}

export function adaptiveRepsTarget(blueprint: WeightedExerciseBlueprint) {
  return uniformTarget(adaptiveCountedSets(blueprint.plannedSets));
}

export function adaptiveEligible(blueprint: WeightedExerciseBlueprint): boolean {
  const reps = adaptiveRepsTarget(blueprint);
  return (
    blueprint.resistance !== 'none' &&
    !!reps &&
    Number.isSafeInteger(reps.min) &&
    Number.isSafeInteger(reps.max) &&
    reps.min > 0 &&
    reps.max >= reps.min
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
    plannedSetsEqual(adaptiveCountedSets(before.plannedSets), adaptiveCountedSets(after.plannedSets)) &&
    (previous.startingWeight && config.startingWeight
      ? sameLoad(previous.startingWeight, config.startingWeight)
      : previous.startingWeight === config.startingWeight) &&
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
  let uniformLoggedLoad: Weight | undefined;
  let mixedLoads = false;
  let effortMissing = false;
  let effortConflict = false;
  let effortLow = false;
  const allowZero = allowsZero(exercise.blueprint.resistance);
  for (const slot of exercise.potentialSets) {
    if (!slot.plannedSetId || !planned.has(slot.plannedSetId)) continue;
    if (!slot.set || !setKindHas(slot.kind, 'countsTowardsProgression')) continue;
    attempted = true;
    if (ambiguous.has(slot.plannedSetId)) continue;
    reps.push(slot.set.repsCompleted);
    const validLoad = validAdaptiveLoad(slot.weight, assignment.weight.unit, { allowZero });
    if (!validLoad || !sameLoad(slot.weight, assignment.weight)) differentLoad = true;
    uniformLoggedLoad ??= slot.weight;
    if (!validLoad || !sameLoad(slot.weight, uniformLoggedLoad)) mixedLoads = true;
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
    uniformLoggedLoad: mixedLoads ? undefined : uniformLoggedLoad,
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

export const DETRAINING_DAYS = 21;
const MS_PER_DAY = 86_400_000;

export interface AdaptiveEquipment {
  canLoad?: ((weight: Weight) => boolean) | undefined;
  quantum?: Weight | undefined;
  maximum?: Weight | undefined;
  /** Origin of a fixed equipment grid, such as the unloaded bar. */
  loadOrigin?: Weight | undefined;
  /** Per-side plate sizes in the configured increment's unit. */
  plateSizes?: readonly number[] | undefined;
}

interface AdaptiveOpeningOptions {
  fallbackStartWeight?: Weight | undefined;
  attemptTimesMs?: readonly (number | undefined)[] | undefined;
  nowMs?: number | undefined;
}

type Attempt = ReturnType<typeof observe> & {
  sourceWorkoutId: string | undefined;
  timeMs: number | undefined;
};

type Decision = Pick<AdaptiveAssignment, 'reason' | 'appliedIncrement' | 'layoffDays'> & { weight?: Weight };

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

function allowsZero(resistance: Resistance): boolean {
  return resistance === 'bodyweight' || resistance === 'assisted';
}

export function validAdaptiveLoad(weight: Weight, unit: WeightUnit, { allowZero = false } = {}): boolean {
  const valid = (entry: Weight) =>
    positiveLoad(entry) ||
    (allowZero && (entry.unit === 'kilograms' || entry.unit === 'pounds') && entry.value.isZero());
  return valid(weight) && valid(entryIn(weight, unit));
}

function plateStep(increment: Weight, plateSizes?: readonly number[]): Weight | undefined {
  const grid = plateSizes && plateIncrementGrid(plateSizes);
  return grid ? new Weight(grid, increment.unit) : undefined;
}

export function smallerStepCandidates(increment: Weight, quantum: Weight, plateSizes?: readonly number[]): Weight[] {
  if (!positiveLoad(increment) || !positiveLoad(quantum)) return [];
  const grid = (plateStep(increment, plateSizes) ?? quantum).convertTo(quantum.unit).value;
  const full = increment.convertTo(quantum.unit).value;
  const first = quantum.value.dividedBy(grid).integerValue(BigNumber.ROUND_CEIL).toNumber();
  const last = full.dividedBy(grid).integerValue(BigNumber.ROUND_CEIL).minus(1).toNumber();
  if (!Number.isSafeInteger(last)) return [];
  const half = full.dividedToIntegerBy(grid.multipliedBy(2)).toNumber();
  const candidates: Weight[] = [];
  for (let n = Math.min(half, last); n >= first; n--) {
    candidates.push(new Weight(grid.multipliedBy(n), quantum.unit));
  }
  for (let n = Math.max(half + 1, first); n <= last; n++) {
    candidates.push(new Weight(grid.multipliedBy(n), quantum.unit));
  }
  return candidates;
}

function twoDifficultJumps(attempts: readonly Attempt[], increment: Weight): boolean {
  // Check size after selecting transitions so a smaller trial supersedes the older misses.
  const recentJumps = attempts
    .filter((a) => !a.differentLoad && a.assignment.appliedIncrement)
    // Parallel or imported attempts can share one issued increase. Count that transition once.
    .filter(
      (jump, index, jumps) =>
        jumps.findIndex((other) => sameLoad(other.assignment.weight, jump.assignment.weight)) === index,
    )
    .slice(0, 2);
  return (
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
    })
  );
}

function nextDecision(
  attempts: readonly Attempt[],
  increment: Weight,
  equipment: AdaptiveEquipment,
  unit: WeightUnit,
  resistance: Resistance,
  nowMs: number | undefined,
): Decision | undefined {
  const [last, before] = attempts;
  if (!last) return undefined;
  const isAssisted = resistance === 'assisted';
  const allowZero = allowsZero(resistance);
  const harder = (candidate: Weight, current: Weight) =>
    isAssisted ? candidate.isLessThan(current) : candidate.isGreaterThan(current);
  const assignedWeight = last.assignment.weight;
  const loggedWeight = last.uniformLoggedLoad;
  const establishing = last.assignment.reason === 'establish';
  const override = !establishing && last.differentLoad;
  if (establishing || override) {
    if (
      !last.complete ||
      !loggedWeight ||
      !validAdaptiveLoad(loggedWeight, unit, { allowZero }) ||
      (override && (!harder(loggedWeight, assignedWeight) || last.belowFloor))
    )
      return { reason: establishing ? 'establish' : 'differentLoad' };
  }
  const weight = establishing || override ? (loggedWeight ?? assignedWeight) : assignedWeight;
  if (!last.complete) return { reason: 'partial' };
  if (
    !establishing &&
    last.belowFloor &&
    before?.complete &&
    !before.differentLoad &&
    before.belowFloor &&
    sameAdaptivePrescription(last.assignment, before.assignment)
  )
    return { reason: 'repeatedMiss' };
  if (last.atCeiling < last.reps.length) return { reason: override ? 'overrideHold' : 'buildReps', weight };
  if (last.effortConflict) return { reason: 'effortConflict', weight };
  if (last.effortLow) return { reason: 'effortLow', weight };
  if (last.effortMissing) return { reason: 'effortMissing', weight };

  if (isAssisted && weight.value.isZero()) return { reason: 'assistanceComplete', weight };
  const { quantum, maximum, canLoad, plateSizes } = equipment;
  const grid = plateStep(increment, plateSizes) ?? quantum;
  const smaller =
    !establishing && !override && quantum && increment.isGreaterThan(quantum) && twoDifficultJumps(attempts, increment)
      ? smallerStepCandidates(increment, quantum, plateSizes)
      : [];
  for (const step of [...smaller, increment]) {
    const current = entryIn(weight, step.unit);
    const appliedIncrement = isAssisted ? Weight.min(step, current) : step;
    const proposed = isAssisted ? current.minus(appliedIncrement) : current.plus(step);
    if (
      !validAdaptiveLoad(step, unit) ||
      !validAdaptiveLoad(proposed, unit, { allowZero }) ||
      !harder(entryIn(proposed, unit), entryIn(weight, unit))
    )
      continue;
    if (
      (maximum && proposed.isGreaterThan(maximum)) ||
      (canLoad ? !canLoad(proposed) : grid && !proposed.value.isZero() && !usableIncrement(step, grid))
    )
      continue;
    const layoffDays =
      nowMs !== undefined && last.timeMs !== undefined ? Math.floor((nowMs - last.timeMs) / MS_PER_DAY) : 0;
    if (Number.isFinite(layoffDays) && layoffDays >= DETRAINING_DAYS)
      return { reason: 'layoffHold', weight, layoffDays };
    const reason = override ? 'overrideIncrease' : step === increment ? 'increase' : 'smallerIncrease';
    return { reason, weight: proposed, appliedIncrement };
  }
  return { reason: 'equipmentLimit', weight };
}

export function suggestedDeloadWeight(
  currentWeight: Weight,
  increment: Weight,
  resistance: Exclude<Resistance, 'none'>,
  equipment: AdaptiveEquipment = {},
): Weight | undefined {
  const allowZero = allowsZero(resistance);
  const unit = increment.unit;
  if (!validAdaptiveLoad(currentWeight, unit, { allowZero }) || !validAdaptiveLoad(increment, currentWeight.unit))
    return undefined;

  const { canLoad, maximum, quantum, plateSizes, loadOrigin } = equipment;
  const current = entryIn(currentWeight, unit);
  const step =
    plateStep(increment, plateSizes) ?? (quantum && positiveLoad(quantum) ? entryIn(quantum, unit) : increment);
  if (!positiveLoad(step)) return undefined;
  const preferredChange = BigNumber.maximum(increment.value, current.value.multipliedBy(0.1));
  if (resistance === 'assisted') {
    const origin = loadOrigin ? entryIn(loadOrigin, unit).value : new BigNumber(0);
    const limit = maximum
      ? BigNumber.min(maximum.convertTo(unit).value, 10 ** MAX_WHOLE_DIGITS)
      : new BigNumber(10 ** MAX_WHOLE_DIGITS);
    const first = current.value
      .plus(preferredChange)
      .minus(origin)
      .dividedBy(step.value)
      .integerValue(BigNumber.ROUND_CEIL);
    for (let value = origin.plus(first.multipliedBy(step.value)); value.lte(limit); value = value.plus(step.value)) {
      const load = new Weight(value, unit);
      if (validAdaptiveLoad(load, currentWeight.unit) && (!canLoad || canLoad(load))) return load;
    }
    return undefined;
  }
  const unloaded = new Weight(0, unit);
  const valid = (load: Weight) =>
    currentWeight.isGreaterThan(load) &&
    validAdaptiveLoad(load, currentWeight.unit, { allowZero }) &&
    (!maximum || !load.isGreaterThan(maximum)) &&
    (!canLoad || canLoad(load));

  function closestOnGrid(origin: Weight): Weight | undefined {
    const remainder = current.value.minus(origin.value).modulo(step.value);
    const firstDrop = remainder.gt(0) ? remainder : remainder.plus(step.value);
    const first = current.value.minus(firstDrop);
    const last = first.minus(origin.value).dividedToIntegerBy(step.value).toNumber();
    const preferred = Math.max(
      0,
      preferredChange.minus(firstDrop).dividedBy(step.value).integerValue(BigNumber.ROUND_CEIL).toNumber(),
    );
    for (let index = preferred; index <= last; index++) {
      const load = new Weight(first.minus(step.value.multipliedBy(index)), unit);
      if (valid(load)) return load;
    }
    for (let index = Math.min(preferred - 1, last); index >= 0; index--) {
      const load = new Weight(first.minus(step.value.multipliedBy(index)), unit);
      if (valid(load)) return load;
    }
    return undefined;
  }

  if (allowZero && current.value.lt(preferredChange) && valid(unloaded)) return unloaded;
  if (loadOrigin) return closestOnGrid(entryIn(loadOrigin, unit));
  // Preserve the current load's offset when no equipment origin is known.
  const remainder = current.value.modulo(step.value);
  const origin = new Weight(remainder, unit);
  return (
    closestOnGrid(origin) ??
    (canLoad && !remainder.isZero() ? closestOnGrid(unloaded) : undefined) ??
    (allowZero && valid(unloaded) ? unloaded : undefined)
  );
}

/** History and optional workout IDs are aligned and in descending workout order. */
export function openAdaptiveExercise(
  blueprint: WeightedExerciseBlueprint,
  history: readonly RecordedWeightedExercise[],
  unit: WeightUnit,
  equipment: AdaptiveEquipment = {},
  sourceWorkoutIds: readonly string[] = [],
  options: AdaptiveOpeningOptions = {},
): RecordedWeightedExercise | undefined {
  const config = blueprint.adaptiveProgression;
  const allowZero = allowsZero(blueprint.resistance);
  if (
    !config ||
    !adaptiveEligible(blueprint) ||
    (config.startingWeight && !validAdaptiveLoad(config.startingWeight, unit, { allowZero })) ||
    !validAdaptiveLoad(config.increment, unit) ||
    !config.slotId ||
    !config.baselineId ||
    (config.targetRir !== undefined &&
      (!Number.isFinite(config.targetRir) || config.targetRir < 0 || config.targetRir > 4))
  )
    return undefined;

  const reps = adaptiveRepsTarget(blueprint)!;
  const countedSets = adaptiveCountedSets(blueprint.plannedSets);
  const attempts = history.flatMap((ex, index) => {
    const assignment = ex.adaptiveAssignment;
    if (
      !assignment ||
      ex.blueprint.resistance !== blueprint.resistance ||
      !validAdaptiveLoad(assignment.weight, unit, { allowZero: allowZero || assignment.reason === 'establish' }) ||
      assignment.slotId !== config.slotId ||
      assignment.baselineId !== config.baselineId ||
      assignment.plannedSetIds.length !== countedSets.length ||
      !repsTargetsEqual(assignment.reps, reps) ||
      assignment.targetRir !== config.targetRir
    )
      return [];
    const result = observe(ex, assignment);
    return result.attempted
      ? [{ ...result, sourceWorkoutId: sourceWorkoutIds[index], timeMs: options.attemptTimesMs?.[index] }]
      : [];
  });
  const last = attempts[0];
  const decision = nextDecision(attempts, config.increment, equipment, unit, blueprint.resistance, options.nowMs) ?? {
    reason: config.startingWeight ? 'starting' : 'establish',
  };
  const fallback = options.fallbackStartWeight;
  const weight =
    decision.weight ??
    last?.assignment.weight ??
    config.startingWeight ??
    (fallback && validAdaptiveLoad(fallback, unit, { allowZero }) ? fallback : new Weight(0, unit));
  const plannedSetIds = countedSets.map((_, i) => config.baselineId + '/' + i);
  const adaptiveAssignment: AdaptiveAssignment = {
    ...decision,
    slotId: config.slotId,
    baselineId: config.baselineId,
    targetRir: config.targetRir,
    reps,
    plannedSetIds,
    plannedWorkingSetIds: plannedSetIds.filter((_, i) => countedSets[i]!.kind === 'working'),
    weight,
    sourceWorkoutId: last?.sourceWorkoutId,
    previousReps: last?.reps ?? [],
    logged: last?.reps.length ?? 0,
    atCeiling: last?.atCeiling ?? 0,
  };
  let countedIndex = 0;
  const assignedWeight = entryIn(weight, unit);
  const unassignedWeight = new Weight(0, unit);
  return new RecordedWeightedExercise(
    blueprint,
    blueprint.plannedSets.map((set) => {
      const counted = setKindHas(set.kind, 'countsTowardsProgression');
      return PotentialSet.of({
        weight: counted ? assignedWeight : unassignedWeight,
        target: set.reps,
        kind: set.kind,
        plannedSetId: counted ? plannedSetIds[countedIndex++] : undefined,
      });
    }),
    undefined,
    [],
    adaptiveAssignment,
  ).withWarmupsFromPlan(unit);
}
