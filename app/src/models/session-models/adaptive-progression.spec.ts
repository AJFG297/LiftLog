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
  DETRAINING_DAYS,
  copyAdaptiveBlueprint,
  createAdaptiveProgression,
  openAdaptiveExercise,
  qualifyingAdaptiveReps,
  reconcileAdaptiveBlueprint,
  sameAdaptivePrescription,
  smallerStepCandidates,
  suggestedDeloadWeight,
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

  it.each(['drop', 'myo'] as const)('keeps the assignment across edits to planned %s sets', (kind) => {
    const [first, second, third] = plan.plannedSets;
    const counted = plan.with({ plannedSets: [first!, { ...second!, kind: 'failure' }, third!] });
    const extra = { kind, reps: { min: 15, max: 15 } };
    const withExtra = reconcileAdaptiveBlueprint(
      counted,
      counted.with({ plannedSets: [extra, ...counted.plannedSets] }),
    );
    const opening = open([log(open([], counted), 12, 12, 12)], withExtra);
    expect(adaptiveEligible(withExtra)).toBe(true);
    expect(opening.adaptiveAssignment).toMatchObject({
      baselineId: 'baseline',
      reason: 'increase',
      weight: kg(62.5),
      reps: { min: 8, max: 12 },
      plannedSetIds: ['baseline/0', 'baseline/1', 'baseline/2'],
      plannedWorkingSetIds: ['baseline/0', 'baseline/2'],
    });
    expect(opening.potentialSets.map((slot) => slot.plannedSetId)).toEqual([
      undefined,
      'baseline/0',
      'baseline/1',
      'baseline/2',
    ]);
    expect(opening.getSet(0)).toMatchObject({ kind, target: extra.reps, weight: kg(0) });

    const extraOnly = opening.withWeight(0, kg(30), 'thisSet').withRepCount(0, 3, at);
    expect(qualifyingAdaptiveReps(extraOnly)).toBeUndefined();
    const complete = [1, 2, 3].reduce((exercise, index) => exercise.withRepCount(index, 12, at), extraOnly);
    expect(qualifyingAdaptiveReps(complete)).toBe(36);
    expect(qualifyingAdaptiveReps(complete.withRepCount(0, undefined, at))).toBe(36);
    const withoutExtra = reconcileAdaptiveBlueprint(withExtra, counted);
    expect(open([complete], withoutExtra).adaptiveAssignment).toMatchObject({
      baselineId: 'baseline',
      reason: 'increase',
      weight: kg(65),
    });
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
      ...(resistance === 'none' ? [RecordedWeightedExercise.fromJSON(legacy)] : []),
    ]) {
      expect(ex.adaptiveAssignment).toEqual(issued.adaptiveAssignment);
      expect(ex.potentialSets.map((s) => s.set?.repsCompleted)).toEqual([12, 12, 12]);
      expect(qualifyingAdaptiveReps(ex)).toBeUndefined();
      expect(open([ex]).adaptiveAssignment!.reason).toBe('starting');
    }
    expect(open([RecordedWeightedExercise.fromJSON(legacy)]).adaptiveAssignment!.reason).toBe('starting');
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
    expect(adaptiveEligible(plan.with({ resistance: 'none' }))).toBe(false);
    expect(adaptiveEligible(plan.with({ plannedSets: [{ kind: 'drop', reps: { min: 8, max: 12 } }] }))).toBe(false);
    expect(adaptiveEligible(plan.with({ plannedSets: [] }))).toBe(false);
    expect(
      adaptiveEligible(
        plan.with({ plannedSets: [...plan.plannedSets, { kind: 'working', reps: { min: 15, max: 15 } }] }),
      ),
    ).toBe(false);
  });
});

describe('adaptive loads beyond the original prescription', () => {
  const withLoad = (exercise: RecordedWeightedExercise, weight: Weight, ...reps: number[]) =>
    log(exercise.with({ potentialSets: exercise.potentialSets.map((set) => set.with({ weight })) }), ...reps);

  it('progresses bodyweight from zero added load and rejects a negative baseline or zero increment', () => {
    const config = createAdaptiveProgression(kg(0), kg(2.5));
    const pullUp = plan.with({ resistance: 'bodyweight', adaptiveProgression: config });
    expect(adaptiveEligible(pullUp)).toBe(true);
    const opened = open([], pullUp);
    expect(opened.adaptiveAssignment).toMatchObject({ weight: kg(0), reason: 'starting' });
    const recorded = RecordedWeightedExercise.fromJSON(log(opened, 12, 12, 12).toJSON());
    expect(recorded.hasLoggedAdaptiveSet).toBe(true);
    expect(qualifyingAdaptiveReps(recorded)).toBe(36);
    expect(open([recorded], pullUp).adaptiveAssignment).toMatchObject({ weight: kg(2.5), reason: 'increase' });
    expect(open([withLoad(opened, kg(-5), 12, 12, 12)], pullUp).adaptiveAssignment).toMatchObject({
      weight: kg(0),
      reason: 'differentLoad',
    });
    for (const invalid of [{ startingWeight: kg(-5) }, { increment: kg(0) }]) {
      expect(
        openAdaptiveExercise(pullUp.with({ adaptiveProgression: { ...config, ...invalid } }), [], 'kilograms'),
      ).toBeUndefined();
    }
  });

  it('round-trips an unset baseline and keeps it through step edits', () => {
    const config = createAdaptiveProgression(undefined, kg(2.5));
    const unset = plan.with({ adaptiveProgression: config });
    const json = unset.toJSON();
    expect(JSON.stringify(json)).not.toContain('startingWeight');
    const parsed = WeightedExerciseBlueprint.fromJSON(json);
    expect(parsed.equals(unset)).toBe(true);
    expect(copyAdaptiveBlueprint(parsed).adaptiveProgression).toMatchObject({ startingWeight: undefined });
    const changedStep = parsed.with({ adaptiveProgression: { ...config, increment: kg(5) } });
    expect(reconcileAdaptiveBlueprint(unset, changedStep).adaptiveProgression?.baselineId).toBe(config.baselineId);
    const changedStart = parsed.with({ adaptiveProgression: { ...config, startingWeight: kg(50) } });
    expect(reconcileAdaptiveBlueprint(unset, changedStart).adaptiveProgression?.baselineId).not.toBe(config.baselineId);
  });

  it('establishes from complete, uniform, valid sets and evaluates performance at the logged load', () => {
    const unset = plan.with({ adaptiveProgression: createAdaptiveProgression(undefined, kg(2.5)) });
    const opened = open([], unset);
    expect(opened.adaptiveAssignment).toMatchObject({ weight: kg(0), reason: 'establish' });
    const withFallback = openAdaptiveExercise(unset, [], 'kilograms', {}, [], { fallbackStartWeight: kg(50) })!;
    const mixed = withLoad(opened, kg(55), 12, 12, 12).withWeight(1, kg(50), 'thisSet');
    for (const attempt of [withLoad(opened, kg(55), 12, 12), log(opened, 12, 12, 12), mixed]) {
      expect(open([attempt], unset).adaptiveAssignment).toMatchObject({ weight: kg(0), reason: 'establish' });
    }
    expect(open([withLoad(withFallback, kg(55), 12)], unset).adaptiveAssignment).toMatchObject({
      weight: kg(50),
      reason: 'establish',
    });
    expect(open([withLoad(opened, kg(55), 12, 8, 7)], unset).adaptiveAssignment).toMatchObject({
      weight: kg(55),
      reason: 'buildReps',
    });
    expect(open([withLoad(opened, kg(55), 12, 12, 12)], unset).adaptiveAssignment).toMatchObject({
      weight: kg(57.5),
      reason: 'increase',
    });
    const bodyweight = unset.with({ resistance: 'bodyweight' });
    expect(open([log(open([], bodyweight), 12, 12, 12)], bodyweight).adaptiveAssignment).toMatchObject({
      weight: kg(2.5),
      reason: 'increase',
    });
  });

  it('promotes only complete, heavier, uniform attempts that reached the rep floor', () => {
    const opened = open();
    const hold = open([withLoad(opened, kg(65), 12, 8, 8)]).adaptiveAssignment;
    expect(hold).toMatchObject({ weight: kg(65), reason: 'overrideHold' });
    expect(hold?.appliedIncrement).toBeUndefined();
    const hit = withLoad(opened, kg(65), 12, 12, 12);
    expect(open([hit]).adaptiveAssignment).toMatchObject({
      weight: kg(67.5),
      appliedIncrement: kg(2.5),
      reason: 'overrideIncrease',
    });
    const limited = openAdaptiveExercise(plan, [hit], 'kilograms', { maximum: kg(65) });
    expect(limited?.adaptiveAssignment).toMatchObject({ weight: kg(65), reason: 'equipmentLimit' });
    const mixed = hit.withWeight(1, kg(60), 'thisSet');
    for (const attempt of [
      withLoad(opened, kg(55), 12, 12, 12),
      withLoad(opened, kg(65), 12, 12),
      withLoad(opened, kg(65), 12, 12, 7),
      mixed,
    ]) {
      expect(open([attempt]).adaptiveAssignment).toMatchObject({ weight: kg(60), reason: 'differentLoad' });
    }
  });

  it.each([undefined, kg(60)])(
    'checks effort at an established or promoted load with starting weight %s',
    (startingWeight) => {
      const effortPlan = plan.with({ adaptiveProgression: createAdaptiveProgression(startingWeight, kg(2.5), 2) });
      const hit = withLoad(open([], effortPlan), kg(65), 12, 12, 12);
      const low = hit.withRpe(0, 9);
      const rated = hit.withRpe(0, 8).withRpe(1, 8).withRpe(2, 8);
      const conflict = rated.withSet(0, (set) => set.with({ kind: 'failure' }));
      for (const [attempt, reason] of [
        [hit, 'effortMissing'],
        [low, 'effortLow'],
        [conflict, 'effortConflict'],
      ] as const) {
        expect(open([attempt], effortPlan).adaptiveAssignment).toMatchObject({ weight: kg(65), reason });
      }
      expect(open([rated], effortPlan).adaptiveAssignment).toMatchObject({
        weight: kg(67.5),
        reason: startingWeight ? 'overrideIncrease' : 'increase',
      });
    },
  );

  it('holds a working load at the 21-day threshold and waits for one fresh successful attempt', () => {
    const atMs = at.toInstant().toEpochMilli();
    const breakMs = DETRAINING_DAYS * 86_400_000;
    const opened = open();
    const recent = log(opened, 12, 12, 12);
    const override = withLoad(opened, kg(65), 12, 12, 12);
    const next = (attempt: RecordedWeightedExercise, elapsed: number, timeMs: number | undefined = atMs) =>
      openAdaptiveExercise(plan, [opened, attempt], 'kilograms', {}, ['unlogged', 'last'], {
        nowMs: atMs + elapsed,
        attemptTimesMs: [atMs + elapsed, timeMs],
      })!;
    expect(next(recent, breakMs - 1).adaptiveAssignment?.reason).toBe('increase');
    expect(next(recent, breakMs).adaptiveAssignment).toMatchObject({
      weight: kg(60),
      reason: 'layoffHold',
      layoffDays: 21,
      sourceWorkoutId: 'last',
    });
    const held = next(override, breakMs + 86_400_000);
    expect(held.adaptiveAssignment).toMatchObject({ weight: kg(65), reason: 'layoffHold', layoffDays: 22 });
    expect(held.adaptiveAssignment?.appliedIncrement).toBeUndefined();
    expect(next(log(held, 12, 12, 12), breakMs, atMs + breakMs).adaptiveAssignment?.reason).toBe('increase');
    expect(next(log(opened, 12, 11, 12), breakMs).adaptiveAssignment?.reason).toBe('buildReps');
    expect(open([recent]).adaptiveAssignment?.reason).toBe('increase');
  });

  it('tries plate combinations nearest a half step before falling back to the full increase', () => {
    const plates = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5];
    const weights = (steps: Weight[]) => steps.map((step) => step.value.toNumber());
    expect(weights(smallerStepCandidates(kg(5), kg(1), plates))).toEqual([2.5, 2, 1.5, 1, 3, 3.5, 4, 4.5]);
    expect(weights(smallerStepCandidates(kg(5), kg(1)))).toEqual([2, 1, 3, 4]);

    const heavy = plan.with({ adaptiveProgression: createAdaptiveProgression(kg(60), kg(5)) });
    const history = [log(open([], heavy), 12, 12, 12)];
    for (let i = 0; i < 2; i++) {
      const jump = open(history, heavy);
      history.unshift(log(jump, 7, 8, 8));
      history.unshift(log(open(history, heavy), 12, 12, 12));
    }
    const next = (canLoad: (weight: Weight) => boolean, nowMs?: number) =>
      openAdaptiveExercise(heavy, history, 'kilograms', { quantum: kg(1), plateSizes: plates, canLoad }, [], {
        nowMs,
        attemptTimesMs: [0],
      })?.adaptiveAssignment;
    expect(next(() => true)).toMatchObject({ reason: 'smallerIncrease', weight: kg(72.5), appliedIncrement: kg(2.5) });
    expect(next((w) => w.equals(kg(73)))).toMatchObject({ reason: 'smallerIncrease', weight: kg(73) });
    expect(next((w) => w.equals(kg(75)))).toMatchObject({ reason: 'increase', weight: kg(75) });
    expect(next(() => true, DETRAINING_DAYS * 86_400_000)).toMatchObject({ reason: 'layoffHold', weight: kg(70) });
  });

  it('suggests a lower load on the equipment grid and allows unloaded bodyweight', () => {
    expect(suggestedDeloadWeight(kg(100), kg(2.5), 'external')).toEqual(kg(90));
    expect(suggestedDeloadWeight(kg(20), kg(5), 'external')).toEqual(kg(15));
    expect(
      suggestedDeloadWeight(kg(61), kg(5), 'external', {
        quantum: kg(2.5),
        canLoad: (weight) => weight.equals(kg(51)),
      }),
    ).toEqual(kg(51));
    expect(
      suggestedDeloadWeight(kg(61), kg(5), 'external', {
        quantum: kg(2.5),
        canLoad: (weight) => weight.value.modulo(2.5).isZero(),
      }),
    ).toEqual(kg(52.5));
    expect(
      suggestedDeloadWeight(kg(61), kg(5), 'external', {
        quantum: kg(2.5),
        loadOrigin: kg(20.5),
      }),
    ).toEqual(kg(53));
    expect(suggestedDeloadWeight(kg(5), kg(5), 'external')).toBeUndefined();
    expect(suggestedDeloadWeight(kg(5), kg(5), 'bodyweight')).toEqual(kg(0));
    expect(suggestedDeloadWeight(kg(0), kg(5), 'bodyweight')).toBeUndefined();
    expect(suggestedDeloadWeight(kg(100), kg(5), 'external', { canLoad: () => false })).toBeUndefined();
  });
});

describe('adaptive assistance', () => {
  function assisted(startingWeight: Weight | undefined = kg(20)) {
    return plan.with({
      resistance: 'assisted',
      adaptiveProgression: { ...plan.adaptiveProgression!, startingWeight },
    });
  }

  it('is eligible and reduces assistance after every set reaches the ceiling', () => {
    const blueprint = assisted();
    expect(adaptiveEligible(blueprint)).toBe(true);
    const attempt = log(open([], blueprint), 12, 12, 12);
    expect(open([attempt], blueprint).adaptiveAssignment).toMatchObject({
      reason: 'increase',
      weight: kg(17.5),
      appliedIncrement: kg(2.5),
    });
  });

  it('reports the actual reduction when clamped, then graduates once all sets succeed at zero', () => {
    const blueprint = assisted(kg(2));
    const initial = log(open([], blueprint), 12, 12, 12);
    const atBodyweight = open([initial], blueprint);
    expect(atBodyweight.adaptiveAssignment).toMatchObject({
      reason: 'increase',
      weight: kg(0),
      appliedIncrement: kg(2),
    });
    const finished = log(atBodyweight, 12, 12, 12);
    expect(qualifyingAdaptiveReps(finished)).toBe(36);
    expect(open([finished], blueprint).adaptiveAssignment).toMatchObject({
      reason: 'assistanceComplete',
      weight: kg(0),
    });
  });

  it.each([
    [15, [10, 10, 10], 'overrideHold', 15],
    [15, [12, 12, 12], 'overrideIncrease', 12.5],
    [25, [12, 12, 12], 'differentLoad', 20],
    [15, [7, 12, 12], 'differentLoad', 20],
    [15, [12, 12], 'differentLoad', 20],
  ] as const)('handles a %s kg override with reps %j as %s', (weight, reps, reason, next) => {
    const blueprint = assisted();
    const attempt = log(open([], blueprint).withWeight(0, kg(weight), 'allSets'), ...reps);
    expect(open([attempt], blueprint).adaptiveAssignment).toMatchObject({ reason, weight: kg(next) });
  });

  it('keeps the assigned assistance after mixed overrides', () => {
    const blueprint = assisted();
    const attempt = log(open([], blueprint).withWeight(0, kg(15), 'thisSet'), 12, 12, 12);
    expect(open([attempt], blueprint).adaptiveAssignment).toMatchObject({ reason: 'differentLoad', weight: kg(20) });
  });

  it('holds after a layoff and requires the effort goal before reducing assistance', () => {
    const blueprint = assisted();
    const attempt = log(open([], blueprint), 12, 12, 12);
    const hold = openAdaptiveExercise(blueprint, [attempt], 'kilograms', {}, [], {
      attemptTimesMs: [at.toInstant().toEpochMilli()],
      nowMs: at.plusDays(DETRAINING_DAYS).toInstant().toEpochMilli(),
    });
    expect(hold?.adaptiveAssignment).toMatchObject({
      reason: 'layoffHold',
      weight: kg(20),
      layoffDays: DETRAINING_DAYS,
    });

    const withEffort = blueprint.with({ adaptiveProgression: { ...blueprint.adaptiveProgression!, targetRir: 2 } });
    expect(open([log(open([], withEffort), 12, 12, 12)], withEffort).adaptiveAssignment).toMatchObject({
      reason: 'effortMissing',
      weight: kg(20),
    });
  });

  it('establishes assistance from a first complete workout at one load', () => {
    const baseline = assisted();
    const blueprint = baseline.with({
      adaptiveProgression: { ...baseline.adaptiveProgression!, startingWeight: undefined },
    });
    const first = open([], blueprint);
    expect(first.adaptiveAssignment).toMatchObject({ reason: 'establish', weight: kg(0) });
    const attempt = log(first.withWeight(0, kg(20), 'allSets'), 10, 10, 10);
    expect(open([attempt], blueprint).adaptiveAssignment).toMatchObject({ reason: 'buildReps', weight: kg(20) });
  });

  it.each([
    [20, 22.5],
    [50, 55],
    [0, 2.5],
    [21, 25],
  ])('deloads %s kg to %s kg of assistance', (start, next) => {
    expect(suggestedDeloadWeight(kg(start), kg(2.5), 'assisted')).toEqual(kg(next));
  });

  it('checks the equipment grid, maximum, and supported loads when adding assistance', () => {
    const equipment = {
      quantum: kg(5),
      loadOrigin: kg(1),
      maximum: kg(31),
      canLoad: (weight: Weight) => weight.equals(kg(31)),
    };
    expect(suggestedDeloadWeight(kg(20), kg(2.5), 'assisted', equipment)).toEqual(kg(31));
    expect(suggestedDeloadWeight(kg(20), kg(2.5), 'assisted', { ...equipment, maximum: kg(30) })).toBeUndefined();
  });
});

it('discards an issued target when an active exercise switches to assisted resistance', () => {
  const started = open();
  const session = makeSession([plan]).withExercise(0, started);
  const assistance = plan.with({ resistance: 'assisted' });
  const result = sessionWithExerciseEdited(session, 0, assistance, { latest: {}, unit: 'kilograms' });
  expect(result.recordedExercises[0]).toMatchObject({
    blueprint: { resistance: 'assisted' },
    adaptiveAssignment: undefined,
  });
});
