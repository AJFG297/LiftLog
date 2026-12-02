import { progressionChoiceOf } from '@/components/presentation/workout-editor/routine-progression';
import { RepsTarget } from '@/models/blueprint-models';
import { topSetIndex } from '@/models/session-models/todays-target';
import { RecordedSet, RecordedWeightedExercise } from '@/models/session-models';
import { setKindHas } from '@/models/session-models/set-kind';
import { nextRecordedExercise } from '@/models/session-models/carry-over';
import {
  adaptiveEligible,
  openAdaptiveExercise,
  type AdaptiveEquipment,
} from '@/models/session-models/adaptive-progression';
import { isRpe } from '@/models/session-models/rpe';
import { Weight, WeightUnit } from '@/models/weight';
import { OffsetDateTime } from '@js-joda/core';
import BigNumber from 'bignumber.js';

/** What moved since the session before: the largest load step toward a harder set, or how far the reps have climbed. */
export type PreviewChange = { axis: 'load'; amount: BigNumber; assisted?: true } | { axis: 'reps'; amount: BigNumber };

/**
 * One session of the preview. `after` counts the sessions since next time (0 is next time itself),
 * `weight` is the hardest working set's load and `reps` the working sets' targets.
 */
export interface PreviewSession {
  kind: 'session';
  after: number;
  weight: BigNumber;
  reps: RepsTarget[];
  change: PreviewChange | undefined;
}

/** Stands for the rungs of a long rep ladder left out of the middle. */
export interface PreviewGap {
  kind: 'gap';
}

export type PreviewRow = PreviewSession | PreviewGap;

/** Sessions shown after next time for Add weight and custom rules. */
const SESSIONS_AHEAD = 3;
/** A ladder longer than this many rows shows its first two and last two with a gap between. */
const MAX_LADDER_ROWS = 5;
/** Stops a ladder whose weight rung can never come round, which the rule editor already warns about. */
const MAX_LADDER_SESSIONS = 30;

/**
 * "If you hit every target": the sessions after next time when every set is logged at the top of its
 * target, played out by the workout carry-over engine itself (`nextRecordedExercise`). `start` is the
 * complete exercise next time opens on, including earned weight and rep targets.
 *
 * Add weight and custom rules show three sessions ahead. Reps, then weight runs until the weight goes up,
 * which is the point of the ladder, leaving out the middle rungs of a long one. Off has nothing to show.
 */
export function adaptivePreviewWeightKnown(start: RecordedWeightedExercise, hasPreviousLoad = false): boolean {
  const assignment = start.adaptiveAssignment;
  return (
    !!assignment &&
    (start.blueprint.resistance === 'bodyweight' ||
      (start.blueprint.resistance === 'assisted' && hasPreviousLoad) ||
      assignment.reason !== 'establish' ||
      assignment.weight.value.gt(0))
  );
}

export function progressionPreview(
  start: RecordedWeightedExercise,
  unit: WeightUnit,
  equipment?: AdaptiveEquipment,
  hasPreviousLoad = false,
): PreviewRow[] {
  const exercise = start.blueprint;
  const assisted = exercise.resistance === 'assisted';
  const choice = progressionChoiceOf(exercise.progression);
  const config = exercise.adaptiveProgression;
  if (config && adaptiveEligible(exercise)) {
    const initial = start.adaptiveAssignment ? start : openAdaptiveExercise(exercise, [], unit, equipment);
    if (!initial) return [];
    const relative = !adaptivePreviewWeightKnown(initial, hasPreviousLoad);
    if (relative && assisted) {
      // The starting assistance is unknown, so there is no absolute load to clamp against yet.
      const [first] = previewRows([initial]);
      if (!first) return [];
      const amount = config.increment.convertTo(unit).value.decimalPlaces(2);
      return [
        first,
        ...Array.from(
          { length: SESSIONS_AHEAD },
          (_, index): PreviewSession => ({
            ...first,
            after: index + 1,
            weight: amount.times(-(index + 1)),
            change: { axis: 'load', amount, assisted: true },
          }),
        ),
      ];
    }
    // External previews need a positive reference load for the model to accept a logged set.
    const opening = relative
      ? openAdaptiveExercise(exercise, [], unit, {}, [], { fallbackStartWeight: new Weight(1, config.increment.unit) })
      : initial;
    const assignment = opening?.adaptiveAssignment;
    if (!opening || !assignment) return [];
    const sessions = [hitTargets(opening, unit)];
    while (sessions.length <= SESSIONS_AHEAD) {
      const next = openAdaptiveExercise(exercise, sessions.slice().reverse(), unit, relative ? undefined : equipment);
      if (!next || next.adaptiveAssignment?.reason === 'assistanceComplete') break;
      sessions.push(hitTargets(next, unit));
    }
    return previewRows(sessions, relative ? assignment.weight.convertTo(unit).value : undefined);
  }
  if (choice === 'off') {
    return [];
  }
  const first = hitTargets(start, unit);

  const sessions = [first];
  const untilWeightMoves = choice === 'double';
  while (sessions.length <= (untilWeightMoves ? MAX_LADDER_SESSIONS : SESSIONS_AHEAD)) {
    const previous = sessions[sessions.length - 1]!;
    const next = hitTargets(
      nextRecordedExercise(exercise, exercise.progressionKey(), { [exercise.progressionKey()]: previous }, unit),
      unit,
    );
    const change = changeBetween(previous, next, first);
    if (assisted && !change && workingSets(next).every((set) => set.weight.value.isZero())) break;
    sessions.push(next);
    if (untilWeightMoves && change?.axis === 'load') {
      break;
    }
  }

  const rows = previewRows(sessions);
  return rows.length > MAX_LADDER_ROWS ? [...rows.slice(0, 2), { kind: 'gap' }, ...rows.slice(-2)] : rows;
}

function previewRows(sessions: RecordedWeightedExercise[], offset = new BigNumber(0)): PreviewSession[] {
  return sessions.map((session, after) => ({
    kind: 'session',
    after,
    weight: (session.potentialSets[topSetIndex(session)]?.weight.value ?? new BigNumber(0)).minus(offset),
    reps: workingSets(session).map((s) => s.target),
    change: after === 0 ? undefined : changeBetween(sessions[after - 1]!, session, sessions[0]!),
  }));
}

function workingSets(exercise: RecordedWeightedExercise) {
  return exercise.potentialSets.filter((s) => setKindHas(s.kind, 'countsTowardsProgression'));
}

/** A weight change wins, since the reps starting over is part of it rather than a change of its own. */
function changeBetween(
  previous: RecordedWeightedExercise,
  next: RecordedWeightedExercise,
  first: RecordedWeightedExercise,
): PreviewChange | undefined {
  const before = workingSets(previous);
  const after = workingSets(next);
  const assisted = next.blueprint.resistance === 'assisted';
  const loadChange = BigNumber.max(
    0,
    ...after.map((s, i) => {
      const delta = s.weight.value.minus(before[i]?.weight.value ?? 0);
      return assisted ? delta.negated() : delta;
    }),
  );
  if (loadChange.isGreaterThan(0)) {
    return { axis: 'load', amount: loadChange, ...(assisted && { assisted: true }) };
  }
  const climbed = (after[0]?.target.max ?? 0) - (workingSets(first)[0]?.target.max ?? 0);
  const moved = after.some((s, i) => s.target.max !== before[i]?.target.max);
  return moved && climbed > 0 ? { axis: 'reps', amount: new BigNumber(climbed) } : undefined;
}

/**
 * Logs every set at the top of its own target. The rules only advance a session that was met, so a
 * session showing anything else would be one that earns nothing.
 */
function hitTargets(exercise: RecordedWeightedExercise, unit: WeightUnit): RecordedWeightedExercise {
  const effort = 10 - (exercise.adaptiveAssignment?.targetRir ?? NaN);
  return exercise.potentialSets.reduce(
    (ex, _, index) =>
      ex.withSet(index, (s) =>
        s.with({
          weight: s.weight.convertTo(unit),
          rpe: isRpe(effort) ? effort : undefined,
          set: RecordedSet.of({
            repsCompleted: ex.repsTargetForSet(index).max,
            completionDateTime: OffsetDateTime.MIN,
          }),
        }),
      ),
    exercise,
  );
}
