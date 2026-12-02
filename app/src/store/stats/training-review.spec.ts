import { OffsetDateTime } from '@js-joda/core';
import { describe, expect, it } from 'vitest';
import { ProgramBlueprint, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { RecordedWeightedExercise, Session } from '@/models/session-models';
import { openAdaptiveExercise } from '@/models/session-models/adaptive-progression';
import { withAddedSet } from '@/models/session-models/set-entry';
import { buildProgressHistory } from './progress-history';
import { previewVolumeEdit, trainingReview } from './training-review';
import { day, kg } from './__test__/progress-fixtures';

const config = { slotId: 'slot', baselineId: 'baseline', startingWeight: kg(60), increment: kg(2.5) };
const lift = WeightedExerciseBlueprint.of({
  name: 'Bench',
  exerciseId: 'bench',
  repsConfig: { type: 'range', min: 8, max: 12 },
  adaptiveProgression: config,
});
const routine = new SessionBlueprint('Press', [lift], '', undefined, 'routine');
const program = new ProgramBlueprint('Program', [routine], day(3, 1));

function workout(
  n: number,
  reps: number[],
  blueprint = lift,
  source = routine,
  history: RecordedWeightedExercise[] = [],
) {
  const opening = openAdaptiveExercise(blueprint, history, 'kilograms')!;
  const at = OffsetDateTime.parse('2026-03-01T10:00:00Z').plusDays(n - 1);
  const recorded = reps.reduce((e, r, i) => e.withRepCount(i, r, at), opening);
  return new Session(String(n), source, [recorded], day(3, n), undefined, undefined);
}
function review(sessions: Session[], active = program) {
  return trainingReview(active, buildProgressHistory(sessions).workouts, day(3, 1));
}

describe('Training review in the active program', () => {
  it.each([
    [[10, 9, 8], [11, 10, 9], 'gain'],
    [[10, 9, 8], [10, 9, 8], 'hold'],
    [[10, 9, 8], [10, 9, 7], 'hold'],
    [[10, 9, 7], [10, 9, 6], 'miss'],
  ] as const)('compares dated reps at one prescription (%s, %s)', (before, after, kind) => {
    const { lifts } = review([workout(1, [...before]), workout(2, [...after])]);
    expect(lifts).toHaveLength(1);
    expect(lifts[0]).toMatchObject({
      kind,
      before,
      after,
      beforeDate: day(3, 1),
      afterDate: day(3, 2),
      target: { min: 8, max: 12 },
    });
  });
  it('requires two complete attempts and never skips over a newer partial attempt', () => {
    const one = workout(1, [10, 9, 7]);
    expect(review([one])).toEqual({ enabled: true, lifts: [] });
    expect(review([one, workout(2, [10, 8, 7]), workout(3, [8])]).lifts).toEqual([]);
  });
  it('keeps the previous two planned attempts when only an added set was logged', () => {
    const opening = openAdaptiveExercise(lift, [], 'kilograms')!;
    const added = withAddedSet({ exercise: opening, drafts: {} }, 'kilograms').exercise;
    const extraOnly = added.withRepCount(3, 10, OffsetDateTime.parse('2026-03-03T10:00:00Z'));
    const third = workout(3, []).with({ recordedExercises: [extraOnly] });
    const { lifts } = review([workout(1, [10, 9, 7]), workout(2, [10, 9, 7]), third]);
    expect(lifts[0]).toMatchObject({ kind: 'miss', afterDate: day(3, 2) });
    expect(opening.previousPerformanceIn([extraOnly])).toBeUndefined();
  });
  it('reviews a straight-set exercise that prescribes a final set to failure', () => {
    const mixed = lift.with({
      plannedSets: lift.plannedSets.map((set, i) => (i === 2 ? { ...set, kind: 'failure' } : set)),
    });
    const planned = routine.withExercise(0, mixed);
    const result = review(
      [workout(1, [10, 9, 7], mixed, planned), workout(2, [10, 9, 6], mixed, planned)],
      program.withSessions([planned]),
    );
    expect(result.lifts[0]).toMatchObject({ kind: 'miss', before: [10, 9, 7], after: [10, 9, 6] });
  });

  it('compares counted sets and removes the last one while keeping planned drop and myo sets', () => {
    const drop = { kind: 'drop', reps: { min: 15, max: 15 } } as const;
    const myo = { kind: 'myo', reps: { min: 5, max: 5 } } as const;
    const mixed = lift.with({ plannedSets: [...lift.plannedSets, drop, myo] });
    const planned = routine.withExercise(0, mixed);
    const { lifts } = review(
      [workout(1, [12, 10, 7, 15, 5], mixed, planned), workout(2, [12, 11, 6], mixed, planned)],
      program.withSessions([planned]),
    );
    expect(lifts).toHaveLength(1);
    const recommendation = lifts[0]!;
    expect(recommendation).toMatchObject({
      kind: 'miss',
      before: [12, 10, 7],
      after: [12, 11, 6],
      edit: { fromSets: 3, load: kg(60) },
    });
    const changed = previewVolumeEdit(planned, recommendation.edit);
    expect(changed.exercises[0]).toMatchObject({ plannedSets: [...lift.plannedSets.slice(0, 2), drop, myo] });
    expect(previewVolumeEdit(changed, recommendation.edit)).toBe(changed);
  });
  it('excludes a different load, slot, baseline, routine, or older period', () => {
    const one = workout(1, [10, 9, 7]);
    for (const change of [{ startingWeight: kg(65) }, { slotId: 'other' }, { baselineId: 'other' }]) {
      const other = lift.with({ adaptiveProgression: { ...config, ...change } });
      expect(review([one, workout(2, [10, 9, 7], other)]).lifts).toEqual([]);
    }
    expect(review([one, workout(2, [10, 9, 7], lift, routine.with({ id: 'other' }))]).lifts).toEqual([]);
    expect(
      trainingReview(program, buildProgressHistory([one, workout(2, [10, 9, 7])]).workouts, day(3, 2)).lifts,
    ).toEqual([]);
  });
  it('starts the reduced-set baseline at the load of the two misses after progressing from 60 to 80 kg', () => {
    const attempts: RecordedWeightedExercise[] = [];
    const sessions: Session[] = [];
    for (let n = 1; n <= 10; n++) {
      const session = workout(n, n <= 8 ? [12, 12, 12] : [10, 8, 7], lift, routine, attempts);
      sessions.push(session);
      const exercise = session.recordedExercises[0];
      if (!(exercise instanceof RecordedWeightedExercise)) throw new Error('Expected bench');
      attempts.unshift(exercise);
    }
    const recommendation = review(sessions).lifts[0]!;
    expect(recommendation.kind).toBe('miss');
    const changed = previewVolumeEdit(routine, recommendation.edit);
    expect(changed.exercises[0]).toMatchObject({
      plannedSets: lift.plannedSets.slice(0, 2),
      adaptiveProgression: { startingWeight: kg(80) },
    });
  });
  it('keeps assistance out of a manual program and never reapplies a preview', () => {
    const sessions = [workout(1, [10, 8, 7]), workout(2, [10, 9, 7])];
    expect(
      review(sessions, program.withSessions([routine.withExercise(0, lift.with({ adaptiveProgression: undefined }))])),
    ).toEqual({ enabled: false, lifts: [] });
    const { edit } = review(sessions).lifts[0]!;
    const changed = previewVolumeEdit(routine, edit);
    expect(changed.exercises[0]).toMatchObject({
      plannedSets: lift.plannedSets.slice(0, 2),
    });
    expect(lift.plannedSets).toHaveLength(3);
    expect(previewVolumeEdit(changed, edit)).toBe(changed);
    for (const override of [{ routineId: 'other' }, { slotId: 'other' }, { baselineId: 'other' }]) {
      expect(previewVolumeEdit(routine, { ...edit, ...override })).toBe(routine);
    }
  });
});
