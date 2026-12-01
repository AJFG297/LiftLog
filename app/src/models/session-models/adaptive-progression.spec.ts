import { OffsetDateTime } from '@js-joda/core';
import { describe, expect, it } from 'vitest';
import { getPlanDiff } from '@/store/program/helpers';
import { ProgramBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { Weight } from '@/models/weight';
import type { RecordedWeightedExerciseJSON } from '@/models/storage/versions/latest';
import { sessionWithExerciseEdited } from './carry-over';
import { makeSession } from './__test__/helpers';
import { RecordedWeightedExercise } from './recorded-weighted-exercise';
import { withAddedSet, withSetKind, withSetRemoved, withSetRestored, withSetLogged, withSetToggled } from './set-entry';
import {
  adaptiveEligible,
  copyAdaptiveBlueprint,
  createAdaptiveProgression,
  openAdaptiveExercise,
  qualifyingAdaptiveReps,
  reconcileAdaptiveBlueprint,
  sameAdaptivePrescription,
} from './adaptive-progression';

const kg = (n: number) => new Weight(n, 'kilograms');
const plan = WeightedExerciseBlueprint.of({
  name: 'Bench',
  exerciseId: 'bench',
  repsConfig: { type: 'range', min: 8, max: 12 },
  adaptiveProgression: { slotId: 'slot', baselineId: 'baseline', startingWeight: kg(60), increment: kg(2.5) },
});
const at = OffsetDateTime.parse('2026-03-04T12:15:00Z');
const open = (history: RecordedWeightedExercise[] = [], blueprint = plan) =>
  openAdaptiveExercise(blueprint, history, 'kilograms')!;
const log = (exercise: RecordedWeightedExercise, ...reps: number[]) =>
  reps.reduce((ex, rep, i) => ex.withRepCount(i, rep, at), exercise);
const first = { list: 'working', index: 0 } as const;

describe('adaptive prescriptions', () => {
  it('credits 33 and 35 reps at the same load, then issues exactly one step for 36', () => {
    const history: RecordedWeightedExercise[] = [];
    for (const [reps, target] of [
      [[12, 11, 10], 60],
      [[12, 12, 11], 60],
      [[12, 12, 12], 62.5],
    ] as const) {
      history.unshift(log(open(history), ...reps));
      expect(qualifyingAdaptiveReps(history[0]!)).toBe(reps.reduce<number>((a, b) => a + b, 0));
      expect(open(history).adaptiveAssignment!.weight.equals(kg(target))).toBe(true);
    }
    const last = open(history);
    expect(open([last, ...history]).adaptiveAssignment).toEqual(last.adaptiveAssignment);
    expect(open([log(last, 10), ...history]).adaptiveAssignment).toMatchObject({
      reason: 'partial',
      logged: 1,
      weight: kg(62.5),
    });
    expect(sameAdaptivePrescription(last.adaptiveAssignment!, history[0]!.adaptiveAssignment!)).toBe(false);
  });

  it('ignores extra rows and partial reps, detects duplicates and preserves IDs only through undo', () => {
    const done = { exercise: log(open(), 12, 12, 12), drafts: {} };
    const removed = withSetRemoved(done, first);
    const added = withAddedSet(removed.state, 'kilograms').exercise.withRepCount(2, 20, at);
    expect(added.getSet(2).plannedSetId).toBeUndefined();
    expect(open([added]).adaptiveAssignment).toMatchObject({ reason: 'partial', logged: 2 });
    const restored = withSetRestored(removed.state, removed.removed!).exercise;
    expect(open([restored]).adaptiveAssignment!.reason).toBe('increase');
    const changed = withSetKind(withSetKind(done, first, 'drop'), first, 'working');
    expect(open([changed.exercise]).adaptiveAssignment!.reason).toBe('partial');
    const duplicate = done.exercise.with({ potentialSets: [...done.exercise.potentialSets, done.exercise.getSet(0)] });
    expect(qualifyingAdaptiveReps(duplicate)).toBeUndefined();
    expect(open([duplicate]).adaptiveAssignment!.reason).toBe('partial');
    const partials = done.exercise.withRepCount(2, 11, at).withSet(2, (s) => s.with({ partialReps: 3 }));
    expect(open([partials]).adaptiveAssignment).toMatchObject({ reason: 'buildReps', atCeiling: 2 });
  });

  it('retains the assignment through typed overrides and round trips; recognizes actual mixed-unit loads', () => {
    const pounds = openAdaptiveExercise(plan, [], 'pounds')!;
    const override = log(pounds, 12, 12, 12).withWeight(0, kg(61), 'thisSet');
    const decoded = RecordedWeightedExercise.fromJSON(
      JSON.parse(JSON.stringify(override)) as RecordedWeightedExerciseJSON,
    );
    expect(decoded.equals(override)).toBe(true);
    expect(decoded.adaptiveAssignment?.weight).toEqual(kg(60));
    const rounded = kg(60).convertTo('pounds').value.decimalPlaces(2);
    expect(open([decoded.withWeight(0, new Weight(rounded, 'pounds'), 'thisSet')]).adaptiveAssignment!.reason).toBe(
      'increase',
    );
    expect(qualifyingAdaptiveReps(decoded)).toBeUndefined();
    expect(open([decoded]).adaptiveAssignment!.reason).toBe('differentLoad');
    expect(open([decoded.withWeight(0, kg(60), 'thisSet')]).adaptiveAssignment!.reason).toBe('increase');
  });

  it('isolates copied slots and changed baselines while preserving a renamed routine slot or a step edit', () => {
    const before = plan.adaptiveProgression!;
    const complete = log(open(), 12, 12, 12);
    const next = reconcileAdaptiveBlueprint(
      plan,
      plan.with({ name: 'Bench Press', adaptiveProgression: { ...before, increment: kg(5) } }),
    );
    expect(open([complete], next).adaptiveAssignment).toMatchObject({ reason: 'increase', weight: kg(65) });
    for (const after of [
      plan.withSets(2),
      plan.with({ repsConfig: { type: 'fixed', reps: 5 } }),
      plan.with({ adaptiveProgression: { ...before, startingWeight: kg(70) } }),
      plan.with({ adaptiveProgression: { ...before, targetRir: 2 } }),
    ]) {
      const updated = reconcileAdaptiveBlueprint(plan, after);
      expect(updated.adaptiveProgression!.baselineId).not.toBe(before.baselineId);
      expect(updated.adaptiveProgression!.slotId).toBe(before.slotId);
      expect(open([complete], updated).adaptiveAssignment!.reason).toBe('starting');
    }
    expect(copyAdaptiveBlueprint(plan).adaptiveProgression!.slotId).not.toBe(before.slotId);
    expect(reconcileAdaptiveBlueprint(plan, plan.with({ exerciseId: 'press' })).adaptiveProgression!.slotId).not.toBe(
      before.slotId,
    );
    expect(createAdaptiveProgression(kg(60), kg(5)).slotId).not.toBe(createAdaptiveProgression(kg(60), kg(5)).slotId);
  });

  it('ends the attempt on a movement replacement and finds previous rows from the same slot', () => {
    const done = log(open(), 12, 12, 12);
    const independent = log(open([], copyAdaptiveBlueprint(plan)), 12, 12, 12);
    expect(open().previousPerformanceIn([independent, done])).toBe(done);
    expect(open([independent]).adaptiveAssignment!.reason).toBe('starting');
    const changed = makeSession([plan])
      .withExercise(0, done)
      .withEditedExercise(0, plan.with({ name: 'Row', exerciseId: 'row' }), false)
      .recordedExercises[0] as RecordedWeightedExercise;
    expect(changed.adaptiveAssignment).toBeUndefined();
    expect(changed.getSet(0).plannedSetId).toBeUndefined();
    expect(open([changed]).adaptiveAssignment!.reason).toBe('starting');
  });

  it.each(['bodyweight', 'none'] as const)('detaches assigned sets after editing resistance to %s', (resistance) => {
    const issued = open();
    const session = makeSession([plan]).withExercise(0, issued);
    const carry = { latest: {}, unit: 'kilograms' } as const;
    const edited = sessionWithExerciseEdited(session, 0, plan.with({ resistance }), carry);
    const done = log(edited.recordedExercises[0] as RecordedWeightedExercise, 12, 12, 12);
    const reverted = sessionWithExerciseEdited(edited.withExercise(0, done), 0, plan, carry);
    const legacy = log(issued, 12, 12, 12).toJSON();
    legacy.blueprint.resistance = resistance;
    for (const ex of [
      done,
      reverted.recordedExercises[0] as RecordedWeightedExercise,
      RecordedWeightedExercise.fromJSON(legacy),
    ]) {
      expect(ex.adaptiveAssignment).toEqual(issued.adaptiveAssignment);
      expect(ex.potentialSets.map((s) => s.set?.repsCompleted)).toEqual([12, 12, 12]);
      expect(qualifyingAdaptiveReps(ex)).toBeUndefined();
      expect(open([ex]).adaptiveAssignment!.reason).toBe('starting');
    }
  });

  it('keeps logged sets without their assigned identity when the exercise editor swaps movements', () => {
    const done = log(open(), 12);
    const swapped = sessionWithExerciseEdited(
      makeSession([plan]).withExercise(0, done),
      0,
      copyAdaptiveBlueprint(plan.with({ name: 'Row', exerciseId: 'row' })),
      { latest: {}, unit: 'kilograms' },
    ).recordedExercises[0] as RecordedWeightedExercise;
    expect(swapped.getSet(0).set).toEqual(done.getSet(0).set);
    expect(swapped.getSet(0).plannedSetId).toBeUndefined();
    expect(swapped.getSet(1).plannedSetId).toBe(swapped.adaptiveAssignment!.plannedSetIds[1]);
    expect(open([log(swapped, 12, 12, 12)], swapped.blueprint).adaptiveAssignment!.reason).toBe('partial');
  });

  it('gates only an opted-in effort target and handles conflicting failure logs', () => {
    const effortPlan = plan.with({
      adaptiveProgression: { ...plan.adaptiveProgression!, targetRir: 1 },
      plannedSets: plan.plannedSets.map((s) => ({ ...s, kind: 'working' })),
    });
    const done = log(open([], effortPlan), 12, 12, 12);
    const reason = (ex: RecordedWeightedExercise, blueprint = effortPlan) =>
      open([ex], blueprint).adaptiveAssignment!.reason;
    expect(reason(done)).toBe('effortMissing');
    expect(reason(done.withAllSets((s) => s.with({ rpe: 9 })))).toBe('increase');
    expect(reason(done.withAllSets((s) => s.with({ rpe: 9.5 })))).toBe('effortLow');
    const failurePlan = effortPlan.with({ plannedSets: plan.plannedSets.map((s) => ({ ...s, kind: 'failure' })) });
    const failure = log(open([], failurePlan), 12, 12, 12);
    const changedKind = withSetKind({ exercise: failure, drafts: {} }, first, 'working');
    const restoredKind = withSetKind(changedKind, first, 'failure');
    expect(restoredKind.exercise.blueprint.plannedSets[0]?.kind).toBe('failure');
    expect(reason(failure, failurePlan)).toBe('effortMissing');
    expect(
      reason(
        failure.withAllSets((s) => s.with({ rpe: 9 })),
        failurePlan,
      ),
    ).toBe('increase');

    const prepared = { exercise: open([], effortPlan).withRpe(1, 9).withRpe(2, 9), drafts: {} };
    const marked = withSetKind(prepared, first, 'failure');
    expect(reason(marked.exercise)).toBe('starting');
    const logged = log(withSetLogged(marked, first, at).exercise, 12, 12, 12);
    const restored = RecordedWeightedExercise.fromJSON(logged.toJSON());
    expect(restored.equals(logged)).toBe(true);
    const session = makeSession([effortPlan]);
    const program = new ProgramBlueprint('Strength', [session.blueprint], session.date);
    expect(getPlanDiff(program, session.withExercise(0, restored), 'program')).toBeUndefined();
    const deliberateEdit = session.withEditedExercise(0, failurePlan, false);
    expect(getPlanDiff(program, deliberateEdit, 'program')).toBeDefined();
    expect(reconcileAdaptiveBlueprint(effortPlan, failurePlan).adaptiveProgression!.baselineId).not.toBe(
      effortPlan.adaptiveProgression!.baselineId,
    );
    expect(reason(restored)).toBe('effortLow');
    const legacy = restored.toJSON();
    delete legacy.adaptiveAssignment!.plannedWorkingSetIds;
    expect(reason(RecordedWeightedExercise.fromJSON(legacy))).toBe('effortMissing');
    const zeroGoal = effortPlan.with({ adaptiveProgression: { ...effortPlan.adaptiveProgression!, targetRir: 0 } });
    const completed = log(open([], zeroGoal), 12, 12, 12).withRpe(1, 8).withRpe(2, 9);
    const markedAfterLogging = withSetKind({ exercise: completed, drafts: {} }, first, 'failure');
    expect(reason(markedAfterLogging.exercise, zeroGoal)).toBe('increase');
    const rated = restored.withRpe(0, 8);
    expect(rated.getSet(0).loggedRpe).toBe(8);
    expect(reason(rated)).toBe('effortConflict');
    expect(reason(rated.withRpe(0, 10))).toBe('effortLow');
    const working = withSetKind({ exercise: rated, drafts: {} }, first, 'working');
    expect(reason(working.exercise)).toBe('increase');
    expect(reason(working.exercise.withRpe(0, undefined))).toBe('effortMissing');
    expect(reason(withSetToggled({ exercise: restored, drafts: {} }, first, at).exercise)).toBe('partial');
    for (const kind of ['warmup', 'drop', 'myo'] as const) {
      const auxiliary = withSetKind(working, first, kind);
      const added = withAddedSet(auxiliary, 'kilograms');
      expect(
        reason(withSetLogged(added, { list: 'working', index: added.exercise.potentialSets.length - 1 }, at).exercise),
      ).toBe('partial');
    }
  });

  it('uses two consecutive comparable misses, ignoring skipped lifts, and holds the assigned load', () => {
    const miss = log(open(), 7, 7, 6);
    expect(open([miss, open(), miss]).adaptiveAssignment).toMatchObject({ reason: 'repeatedMiss', weight: kg(60) });
    expect(open([miss, log(open(), 8), miss]).adaptiveAssignment!.reason).toBe('buildReps');
  });

  it('adjusts a proven difficult step only when equipment supports a smaller load', () => {
    const blueprint = plan.with({ adaptiveProgression: { ...plan.adaptiveProgression!, increment: kg(5) } });
    const history: RecordedWeightedExercise[] = [];
    const next = (quantum?: Weight, maximum?: Weight) =>
      openAdaptiveExercise(blueprint, history, 'kilograms', { quantum, maximum })!;
    history.unshift(log(next(), 12, 12, 12));
    expect(next(kg(3)).adaptiveAssignment!.reason).toBe('equipmentLimit');
    const exact = (canLoad: (weight: Weight) => boolean) =>
      openAdaptiveExercise(blueprint, history, 'kilograms', { quantum: kg(3), canLoad })!.adaptiveAssignment!.reason;
    expect(exact((weight) => weight.equals(kg(65)))).toBe('increase');
    expect(exact((weight) => weight.equals(kg(60)))).toBe('equipmentLimit');
    expect(next(kg(2.5), kg(63)).adaptiveAssignment!.reason).toBe('equipmentLimit');
    for (let i = 0; i < 2; i++) {
      expect(next(kg(2.5)).adaptiveAssignment!.reason).toBe('increase');
      history.unshift(log(next(kg(2.5)), 8, 7, 7));
      history.unshift(log(next(kg(2.5)), 12, 12, 12));
      if (i === 0) {
        const duplicated = [history[0]!, history[1]!, history[1]!];
        expect(
          openAdaptiveExercise(blueprint, duplicated, 'kilograms', { quantum: kg(2.5) })!.adaptiveAssignment!.reason,
        ).toBe('increase');
      }
    }
    expect(next(kg(2.5)).adaptiveAssignment).toMatchObject({ reason: 'smallerIncrease', weight: kg(72.5) });
    expect(next().adaptiveAssignment).toMatchObject({ reason: 'increase', weight: kg(75) });
    expect(exact((weight) => weight.equals(kg(75)))).toBe('increase');
    const trial = next(kg(2.5));
    history.unshift(log(trial, 12, 12, 12));
    expect(next(kg(2.5)).adaptiveAssignment).toMatchObject({ reason: 'increase', weight: kg(77.5) });
    history[0] = log(trial, 7);
    history.unshift(log(next(kg(2.5)), 12, 12, 12));
    expect(next(kg(2.5)).adaptiveAssignment).toMatchObject({ reason: 'increase', weight: kg(77.5) });
  });

  it('checks both entry units, stored inputs and the sum before consulting equipment', () => {
    const config = plan.adaptiveProgression!;
    for (const load of [kg(0), kg(-1), kg(NaN), kg(Infinity), kg(10000), kg(1.001), Weight.NIL]) {
      for (const field of ['increment', 'startingWeight']) {
        const bad = plan.with({ adaptiveProgression: { ...config, [field]: load } });
        expect(openAdaptiveExercise(bad, [], 'kilograms')).toBeUndefined();
      }
    }
    const limit = plan.with({ adaptiveProgression: { ...config, startingWeight: kg(9999.98), increment: kg(0.01) } });
    const first = log(open([], limit), 12, 12, 12);
    const last = open([first], limit);
    expect(last.adaptiveAssignment?.weight).toEqual(kg(9999.99));
    const hold = openAdaptiveExercise(limit, [log(last, 12, 12, 12)], 'kilograms', {
      canLoad: () => {
        throw new Error('Unloggable load reached plate calculation');
      },
    });
    expect(hold?.adaptiveAssignment).toMatchObject({ weight: kg(9999.99), reason: 'equipmentLimit' });
    expect(openAdaptiveExercise(limit, [], 'pounds')).toBeUndefined();
    const corrupt = first.with({ adaptiveAssignment: { ...first.adaptiveAssignment!, weight: kg(1e20) } });
    expect(open([corrupt], limit).adaptiveAssignment?.reason).toBe('starting');
    const imperial = openAdaptiveExercise(plan, [], 'pounds')!;
    expect(imperial.getSet(0).weight).toEqual(new Weight(132.28, 'pounds'));
    expect(openAdaptiveExercise(plan, [log(imperial, 12, 12, 12)], 'pounds')?.getSet(0).weight).toEqual(
      new Weight(137.79, 'pounds'),
    );
  });

  it('leaves legacy and ineligible prescriptions on their existing path', () => {
    expect(openAdaptiveExercise(WeightedExerciseBlueprint.empty(), [], 'kilograms')).toBeUndefined();
    expect(adaptiveEligible(plan.with({ resistance: 'bodyweight' }))).toBe(false);
    expect(adaptiveEligible(plan.with({ plannedSets: [{ kind: 'drop', reps: { min: 8, max: 12 } }] }))).toBe(false);
    expect(adaptiveEligible(plan.with({ plannedSets: [] }))).toBe(false);
  });
});
