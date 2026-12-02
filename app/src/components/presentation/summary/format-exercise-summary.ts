import { type Resistance, formatPlannedSets, formatRepsTarget, uniformWorkingTarget } from '@/models/blueprint-models';
import { RecordedExercise, RecordedWeightedExercise, Session } from '@/models/session-models';
import { assistedLoadText, bodyweightLoadText, shortFormatWeightUnit, Weight } from '@/models/weight';
import { formatDistance } from '@/utils/distance';
import { formatCardioTarget } from '@/utils/format-cardio-target';
import { formatTimeSpan } from '@/utils/format-time-span';
import { localeFormatBigNumber } from '@/utils/locale-bignumber';
import { formatRpe, Rpe } from '@/models/session-models/rpe';
import { setLabels } from '@/models/session-models/set-kind';
import { formatCompletedReps } from '@/models/session-models/partial-reps';

/**
 * A text rendering of an exercise, for surfaces that summarise a session rather than let you work through it.
 * Sets that repeat collapse into a multiplier -- three identical sets are one fact, not three -- but sets that
 * differ are kept apart, because a pyramid is the interesting thing about a pyramid. A weightless exercise says
 * nothing about weight rather than claiming "0 kg". A set reads `3 × 5 100kg @8`: `@` is kept for RPE, so the
 * weight goes unmarked. A set that is not a working set leads with its letter, `D 12 40kg`, and never joins a
 * working set's run. A no-break space holds the letter to its reps when the line wraps.
 */
export function formatExerciseSummary(
  exercise: RecordedExercise,
  options: { isFilled: boolean; showWeight: boolean; bodyweightLabel: string },
): string {
  if (exercise instanceof RecordedWeightedExercise) {
    const { resistance } = exercise.blueprint;
    // An exercise with no load has nothing to say about one.
    const showWeight = options.showWeight && exercise.tracksResistance;
    const label = options.bodyweightLabel;
    return options.isFilled
      ? formatRuns(filledRuns(exercise, showWeight, resistance, label))
      : formatPlanned(exercise, showWeight, resistance, label);
  }

  const sets = options.isFilled
    ? exercise.sets.map((set) =>
        [
          set.duration && formatTimeSpan(set.duration),
          set.distance && formatDistance(set.distance),
          set.incline && `${localeFormatBigNumber(set.incline)} incl`,
          set.resistance && `${localeFormatBigNumber(set.resistance)} res`,
        ]
          .filter((part) => !!part)
          .join(' '),
      )
    : exercise.sets.map((set) => formatCardioTarget(set.blueprint.target));

  return collapse(sets.filter((set) => set.length > 0)).join(' · ');
}

/** Kilograms-and-pounds arithmetic is not a thing, so the session's own unit wins. */
export function formatSessionVolume(session: Session): string | undefined {
  let total: Weight | undefined;

  for (const exercise of session.recordedExercises) {
    if (!(exercise instanceof RecordedWeightedExercise)) continue;

    for (const potentialSet of exercise.setsCountingTowards('countsTowardsVolume')) {
      if (!potentialSet.set) continue;
      const weight = exercise.effectiveWeight(potentialSet, session.bodyweight);
      if (weight.value.isZero()) continue;

      const moved = weight.multipliedBy(potentialSet.set.repsCompleted);
      total = total ? total.plus(moved) : moved;
    }
  }

  return total?.shortLocaleFormat(0);
}

interface SetRun {
  label: string;
  weight: string;
  rpe?: Rpe | undefined;
  count: number;
}

function filledRuns(
  exercise: RecordedWeightedExercise,
  showWeight: boolean,
  resistance: Resistance,
  bodyweightLabel: string,
): SetRun[] {
  const kindLabels = setLabels(exercise.potentialSets.map((potentialSet) => potentialSet.kind));
  return runsOf(
    exercise.potentialSets.flatMap((potentialSet, index) => {
      if (!potentialSet.set) return [];
      const reps = formatCompletedReps(potentialSet.set.repsCompleted, potentialSet.loggedPartialReps);
      return [
        {
          label: potentialSet.kind === 'working' ? reps : `${kindLabels[index]}\u00A0${reps}`,
          weight: weightOf(potentialSet.weight, showWeight, resistance, bodyweightLabel),
          rpe: potentialSet.loggedRpe,
        },
      ];
    }),
  );
}

/**
 * A plan is a shape, not a log, so it collapses to one line: `sets × reps` when every set is a working set
 * with the same target, or the per-set targets spelled out (`12/10/8`, `5/5/F 5/D 12`) otherwise. A rep
 * range shows as `min–max`. The weight, when shown, becomes a range if it steps between sets.
 *
 * Targets come off the sets rather than the blueprint, since a rule that has climbed the reps leaves the
 * plan's numbers behind and the card would otherwise promise a session you are not about to do.
 */
function formatPlanned(
  exercise: RecordedWeightedExercise,
  showWeight: boolean,
  resistance: Resistance,
  bodyweightLabel: string,
): string {
  const sets = exercise.potentialSets;
  const targets = sets.map((set, index) => ({ reps: exercise.repsTargetForSet(index), kind: set.kind }));
  const uniform = uniformWorkingTarget(targets);
  const shape =
    uniform === undefined ? formatPlannedSets(targets, '/') : `${sets.length} × ${formatRepsTarget(uniform)}`;

  if (resistance === 'assisted' || resistance === 'bodyweight') {
    if (!showWeight) {
      return shape;
    }
    const heaviest = Weight.max(...sets.map((set) => set.weight));
    const lightest = Weight.min(...sets.map((set) => set.weight));
    const suffix = heaviest.equals(lightest)
      ? weightOf(heaviest, true, resistance, bodyweightLabel)
      : resistance === 'assisted'
        ? `${weightOf(heaviest, true, resistance, bodyweightLabel)} to ${weightOf(lightest, true, resistance, bodyweightLabel)}`
        : `${bodyweightLabel} ${signedWeight(lightest)}–${signedWeight(heaviest)}`;
    return `${shape} ${suffix}`;
  }

  const weights = sets.map((set) => set.weight).filter((weight) => !weight.value.isZero());
  if (!showWeight || weights.length === 0) {
    return shape;
  }

  const heaviest = Weight.max(...weights);
  const lightest = Weight.min(...weights);

  // The unit belongs to the range, not to each end of it.
  return heaviest.equals(lightest)
    ? `${shape} ${heaviest.shortLocaleFormat()}`
    : `${shape} ${lightest.shortLocaleFormat()}–${heaviest.shortLocaleFormat()}`;
}

/** A signed weight for a bodyweight range end: `+10kg`, `-20kg`. */
function signedWeight(weight: Weight): string {
  const sign = weight.value.isGreaterThan(0) ? '+' : '';
  return `${sign}${weight.shortLocaleFormat()}`;
}

function weightOf(weight: Weight, showWeight: boolean, resistance: Resistance, bodyweightLabel: string): string {
  if (!showWeight) {
    return '';
  }
  if (resistance === 'assisted') {
    return assistedLoadText(
      weight,
      bodyweightLabel,
      `${localeFormatBigNumber(weight.value)} ${shortFormatWeightUnit(weight.unit)}`,
    );
  }
  if (resistance === 'bodyweight') {
    return bodyweightLoadText(weight, bodyweightLabel, weight.shortLocaleFormat());
  }
  return !weight.value.isZero() ? weight.shortLocaleFormat() : '';
}

function runsOf(sets: Omit<SetRun, 'count'>[]): SetRun[] {
  const runs: SetRun[] = [];

  for (const set of sets) {
    const previous = runs.at(-1);
    if (previous && previous.label === set.label && previous.weight === set.weight && previous.rpe === set.rpe) {
      previous.count++;
    } else {
      runs.push({ ...set, count: 1 });
    }
  }

  return runs;
}

/**
 * Each run names its own weight: with no marker between reps and weight, `2 × 12, 10 60kg` would not say
 * whether the 12s were at 60kg too.
 */
function formatRuns(runs: SetRun[]): string {
  return runs
    .map((run) =>
      [run.count > 1 ? `${run.count} × ${run.label}` : run.label, run.weight, run.rpe && formatRpe(run.rpe)]
        .filter((part) => !!part)
        .join(' '),
    )
    .join(' · ');
}

function collapse(labels: string[]): string[] {
  return runsOf(labels.map((label) => ({ label, weight: '' }))).map((run) =>
    run.count > 1 ? `${run.count} × ${run.label}` : run.label,
  );
}
