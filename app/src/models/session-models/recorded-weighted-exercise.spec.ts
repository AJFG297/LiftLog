import { describe, it, expect, beforeEach } from 'vitest';
import { Weight } from '@/models/weight';
import {
  PotentialSet,
  RecordedSet,
  RecordedWeightedExercise,
} from '@/models/session-models/recorded-weighted-exercise';
import {
  emptyPotentialSet,
  filledPotentialSet,
  makeRecordedExercise,
  makeWeightedBlueprint,
  tick,
} from '@/models/session-models/__test__/helpers';
import { IndexOutOfBoundsError } from '@/utils/index-out-of-bounds';
import { RPE_VALUES } from '@/models/session-models/rpe';
import fc from 'fast-check';

describe('RecordedWeightedExercise.withWeight', () => {
  let exercise: RecordedWeightedExercise;
  const light = new Weight(60, 'kilograms');
  const heavy = new Weight(120, 'kilograms');

  beforeEach(() => {
    const t = tick();
    exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [
        filledPotentialSet(10, t), // set 0 – completed
        emptyPotentialSet(light), // set 1 – uncompleted
        emptyPotentialSet(light), // set 2 – uncompleted
      ],
      undefined,
    );
  });

  it('thisSet only changes the targeted set', () => {
    const result = exercise.withWeight(1, heavy, 'thisSet');
    expect(result.potentialSets[0]!.weight).toEqual(exercise.potentialSets[0]!.weight);
    expect(result.potentialSets[1]!.weight).toEqual(heavy);
    expect(result.potentialSets[2]!.weight).toEqual(light);
  });

  it('uncompletedSets leaves completed sets alone', () => {
    const originalCompletedWeight = exercise.potentialSets[0]!.weight;
    const result = exercise.withWeight(1, heavy, 'uncompletedSets');
    expect(result.potentialSets[0]!.weight).toEqual(originalCompletedWeight);
    expect(result.potentialSets[1]!.weight).toEqual(heavy);
    expect(result.potentialSets[2]!.weight).toEqual(heavy);
  });

  it('allSets updates every set including completed ones', () => {
    const result = exercise.withWeight(0, heavy, 'allSets');
    expect(result.potentialSets.every((s) => s.weight.equals(heavy))).toBe(true);
  });
});

// ─── getSet ───────────────────────────────────────────────────────────────────

describe('RecordedWeightedExercise.getSet', () => {
  it('returns the set at the index', () => {
    const set = emptyPotentialSet(60);
    const exercise = new RecordedWeightedExercise(makeWeightedBlueprint(), [set], undefined);
    expect(exercise.getSet(0)).toBe(set);
  });

  it('throws when the index is out of bounds', () => {
    const exercise = new RecordedWeightedExercise(makeWeightedBlueprint(), [], undefined);
    expect(() => exercise.getSet(0)).toThrow(IndexOutOfBoundsError);
  });
});

// ─── withRepCount ─────────────────────────────────────────────────────────────

describe('RecordedWeightedExercise.withRepCount', () => {
  it('records a set with the given reps', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(makeWeightedBlueprint(), [emptyPotentialSet(60)], undefined);

    const result = exercise.withRepCount(0, 8, t);

    expect(result.potentialSets[0]!.set).toEqual(RecordedSet.of({ repsCompleted: 8, completionDateTime: t }));
  });

  it('clears the set when reps is undefined', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(makeWeightedBlueprint(), [filledPotentialSet(10, t)], undefined);

    const result = exercise.withRepCount(0, undefined, t);

    expect(result.potentialSets[0]!.set).toBeUndefined();
  });
});

// ─── equals ───────────────────────────────────────────────────────────────────

describe('RecordedWeightedExercise.equals', () => {
  const t = tick();
  const base = () => new RecordedWeightedExercise(makeWeightedBlueprint(), [filledPotentialSet(10, t)], 'note');

  it('is false against undefined', () => {
    expect(base().equals(undefined)).toBe(false);
  });

  it('is true against itself', () => {
    const e = base();
    expect(e.equals(e)).toBe(true);
  });

  it('is true for a structurally equal exercise', () => {
    expect(base().equals(base())).toBe(true);
  });

  it('is false when notes differ', () => {
    expect(base().equals(base().with({ notes: 'other' }))).toBe(false);
  });

  it('is false when the number of sets differs', () => {
    expect(base().equals(base().with({ potentialSets: [] }))).toBe(false);
  });
});

// ─── derived properties ───────────────────────────────────────────────────────

describe('RecordedWeightedExercise derived values', () => {
  it('currentSetIndex points at the first uncompleted set', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, t), emptyPotentialSet(60)],
      undefined,
    );
    expect(exercise.currentSetIndex).toBe(1);
  });

  it('totalWeightLifted sums weight times reps completed', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [
        filledPotentialSet(5, t, new Weight(100, 'kilograms')),
        filledPotentialSet(3, t, new Weight(50, 'kilograms')),
        emptyPotentialSet(50),
      ],
      undefined,
    );
    expect(exercise.totalWeightLifted).toEqual(new Weight(650, 'kilograms'));
  });

  it('duration spans the earliest to latest completion time', () => {
    const first = tick();
    const last = first.plusSeconds(90);
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, last), filledPotentialSet(10, first)],
      undefined,
    );
    expect(exercise.earliestTime).toEqual(first);
    expect(exercise.latestTime).toEqual(last);
    expect(exercise.duration!.seconds()).toBe(90);
  });

  it('duration is undefined when nothing is recorded', () => {
    const exercise = RecordedWeightedExercise.empty(makeWeightedBlueprint(), 'kilograms');
    expect(exercise.duration).toBeUndefined();
  });

  it('isSuccessForProgressiveOverload requires every set to hit the target reps', () => {
    const t = tick();
    const success = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, t), filledPotentialSet(11, t)],
      undefined,
    );
    const failure = success.withRepCount(1, 9, t);
    expect(success.isSuccessForProgressiveOverload).toBe(true);
    expect(failure.isSuccessForProgressiveOverload).toBe(false);
  });
});

// ─── bodyweight fold-in ────────────────────────────────────────────────────────

describe('RecordedWeightedExercise bodyweight fold-in', () => {
  const bodyweight = new Weight(80, 'kilograms');

  function bodyweightExercise(addedKg: number, reps = 5) {
    return new RecordedWeightedExercise(
      makeWeightedBlueprint({ name: 'Pull Up', resistance: 'bodyweight' }),
      [filledPotentialSet(reps, tick(), new Weight(addedKg, 'kilograms'))],
      undefined,
    );
  }

  it('effectiveWeight adds the bodyweight to the stored added load', () => {
    const ex = bodyweightExercise(10);
    expect(ex.effectiveWeight(ex.potentialSets[0]!, bodyweight)).toEqual(new Weight(90, 'kilograms'));
  });

  it('effectiveWeight subtracts assistance from the bodyweight', () => {
    const ex = bodyweightExercise(-20);
    expect(ex.effectiveWeight(ex.potentialSets[0]!, bodyweight)).toEqual(new Weight(60, 'kilograms'));
  });

  it('effectiveWeight falls back to only the added weight when bodyweight is unknown', () => {
    const ex = bodyweightExercise(10);
    expect(ex.effectiveWeight(ex.potentialSets[0]!, undefined)).toEqual(new Weight(10, 'kilograms'));
  });

  it('effectiveWeight ignores the bodyweight for a plain weighted exercise', () => {
    const ex = new RecordedWeightedExercise(
      makeWeightedBlueprint({ name: 'Row' }),
      [filledPotentialSet(5, tick(), new Weight(10, 'kilograms'))],
      undefined,
    );
    expect(ex.effectiveWeight(ex.potentialSets[0]!, bodyweight)).toEqual(new Weight(10, 'kilograms'));
  });

  it('totalWeightLiftedWith folds the bodyweight into every set', () => {
    const ex = bodyweightExercise(10, 5); // (80 + 10) × 5
    expect(ex.totalWeightLiftedWith(bodyweight)).toEqual(new Weight(450, 'kilograms'));
  });

  it('maxWeightWith reports the heaviest effective load', () => {
    const ex = bodyweightExercise(10);
    expect(ex.maxWeightWith(bodyweight)).toEqual(new Weight(90, 'kilograms'));
  });

  it('the zero-arg totalWeightLifted counts only the added weight', () => {
    const ex = bodyweightExercise(10, 5); // 10 × 5, no bodyweight folded in
    expect(ex.totalWeightLifted).toEqual(new Weight(50, 'kilograms'));
  });
});

// ─── rep schemes: ranges & pyramids ───────────────────────────────────────────

describe('RecordedWeightedExercise.withCycledRepCount', () => {
  it('fills an empty set to the top of a rep range', () => {
    const bp = makeWeightedBlueprint().with({ repsConfig: { type: 'range', min: 10, max: 12 } });
    const result = RecordedWeightedExercise.empty(bp, 'kilograms').withCycledRepCount(0, tick());
    expect(result.getSet(0).set?.repsCompleted).toBe(12);
  });

  it('fills each set to its own target for a pyramid', () => {
    const bp = makeWeightedBlueprint().with({
      sets: 3,
      repsConfig: {
        type: 'perSet',
        targets: [
          { min: 12, max: 12 },
          { min: 10, max: 10 },
          { min: 8, max: 8 },
        ],
      },
    });
    const exercise = RecordedWeightedExercise.empty(bp, 'kilograms');
    expect(exercise.withCycledRepCount(0, tick()).getSet(0).set?.repsCompleted).toBe(12);
    expect(exercise.withCycledRepCount(2, tick()).getSet(2).set?.repsCompleted).toBe(8);
  });

  it('decrements from the top on repeated taps', () => {
    const bp = makeWeightedBlueprint().with({ repsConfig: { type: 'range', min: 10, max: 12 } });
    const once = RecordedWeightedExercise.empty(bp, 'kilograms').withCycledRepCount(0, tick());
    expect(once.withCycledRepCount(0, tick()).getSet(0).set?.repsCompleted).toBe(11);
  });
});

describe('RecordedWeightedExercise.isSuccessForProgressiveOverload with rep schemes', () => {
  it('requires the top of the range on every set', () => {
    const bp = makeWeightedBlueprint().with({ sets: 2, repsConfig: { type: 'range', min: 10, max: 12 } });
    const topOnAll = makeRecordedExercise(bp, [12, 12]);
    const oneShort = makeRecordedExercise(bp, [12, 11]);
    expect(topOnAll.isSuccessForProgressiveOverload).toBe(true);
    expect(oneShort.isSuccessForProgressiveOverload).toBe(false);
  });

  it("uses each set's own target for a pyramid", () => {
    const bp = makeWeightedBlueprint().with({
      sets: 3,
      repsConfig: {
        type: 'perSet',
        targets: [
          { min: 12, max: 12 },
          { min: 10, max: 10 },
          { min: 8, max: 8 },
        ],
      },
    });
    const t = tick();
    const hit = makeRecordedExercise(bp, [12, 10, 8]);
    const miss = hit.withRepCount(2, 7, t);
    expect(hit.isSuccessForProgressiveOverload).toBe(true);
    expect(miss.isSuccessForProgressiveOverload).toBe(false);
  });
});

// ─── JSON round-trips ─────────────────────────────────────────────────────────

describe('RecordedWeightedExercise JSON', () => {
  it('round-trips through toJSON/fromJSON', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, t), emptyPotentialSet(60)],
      'a note',
    );

    const restored = RecordedWeightedExercise.fromJSON(exercise.toJSON());

    expect(restored.equals(exercise)).toBe(true);
  });

  it('RecordedSet round-trips and compares by value', () => {
    const t = tick();
    const set = RecordedSet.of({ repsCompleted: 7, completionDateTime: t });
    const restored = RecordedSet.fromJSON(set.toJSON());
    expect(restored.equals(set)).toBe(true);
    expect(set.equals(undefined)).toBe(false);
    expect(set.equals(set)).toBe(true);
    expect(set.equals(RecordedSet.of({ repsCompleted: 8, completionDateTime: t }))).toBe(false);
  });

  it('PotentialSet round-trips and compares by value', () => {
    const t = tick();
    const filled = filledPotentialSet(10, t);
    const empty = emptyPotentialSet(60);
    expect(PotentialSet.fromJSON(filled.toJSON()).equals(filled)).toBe(true);
    expect(PotentialSet.fromJSON(empty.toJSON()).equals(empty)).toBe(true);
    expect(filled.equals(undefined)).toBe(false);
    expect(filled.equals(filled)).toBe(true);
    expect(filled.equals(empty)).toBe(false);
  });
});

// ─── RPE ──────────────────────────────────────────────────────────────────────

describe('RecordedWeightedExercise RPE', () => {
  const unlogged = () => new RecordedWeightedExercise(makeWeightedBlueprint(), [emptyPotentialSet()], undefined);

  it('picking an RPE on an unlogged set does not log it', () => {
    const result = unlogged().withRpe(0, 8);
    expect(result.getSet(0).set).toBeUndefined();
    expect(result.getSet(0).rpe).toBe(8);
  });

  it('keeps an RPE picked before the set through any mix of cycling, exact reps and clearing', () => {
    const rpe = fc.constantFrom(...RPE_VALUES);
    const repOperation = fc.oneof(
      fc.constant((exercise: RecordedWeightedExercise) => exercise.withCycledRepCount(0, tick())),
      fc
        .integer({ min: 0, max: 30 })
        .map((reps) => (exercise: RecordedWeightedExercise) => exercise.withRepCount(0, reps, tick())),
      fc.constant((exercise: RecordedWeightedExercise) => exercise.withRepCount(0, undefined, tick())),
    );
    fc.assert(
      fc.property(rpe, fc.array(repOperation, { minLength: 1, maxLength: 15 }), (value, operations) => {
        const exercise = operations.reduce((current, operation) => operation(current), unlogged().withRpe(0, value));
        expect(exercise.getSet(0).rpe).toBe(value);
      }),
    );
  });

  it('keeps the RPE when exact reps are entered, and when the reps are cleared', () => {
    const rated = unlogged().withRpe(0, 9.5);
    const logged = rated.withRepCount(0, 7, tick());
    expect(logged.getSet(0).rpe).toBe(9.5);
    expect(logged.withRepCount(0, undefined, tick()).getSet(0).rpe).toBe(9.5);
  });

  it('only the explicit clear removes it', () => {
    expect(unlogged().withRpe(0, 7).withRpe(0, undefined).getSet(0).rpe).toBeUndefined();
  });

  it('shows the RPE as logged only once the set is', () => {
    const rated = unlogged().withRpe(0, 8);
    expect(rated.getSet(0).loggedRpe).toBeUndefined();
    expect(rated.withCycledRepCount(0, tick()).getSet(0).loggedRpe).toBe(8);
  });

  it('withoutUnloggedSetMetadata drops the RPE from sets never logged and keeps it on logged ones', () => {
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, tick()).with({ rpe: 8 }), emptyPotentialSet().with({ rpe: 9 })],
      undefined,
    );
    const result = exercise.withoutUnloggedSetMetadata();
    expect(result.getSet(0).rpe).toBe(8);
    expect(result.getSet(1).rpe).toBeUndefined();
  });

  it('withoutUnloggedSetMetadata returns the same exercise when there is nothing to drop', () => {
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, tick()).with({ rpe: 8 }), emptyPotentialSet()],
      undefined,
    );
    expect(exercise.withoutUnloggedSetMetadata()).toBe(exercise);
  });

  it('round-trips RPE through JSON', () => {
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, tick()).with({ rpe: 8.5 }), emptyPotentialSet()],
      undefined,
    );
    const rebuilt = RecordedWeightedExercise.fromJSON(exercise.toJSON());
    expect(rebuilt.equals(exercise)).toBe(true);
    expect(rebuilt.getSet(0).rpe).toBe(8.5);
    expect(rebuilt.getSet(1).rpe).toBeUndefined();
  });

  it('ignores an RPE outside the scale when reading JSON', () => {
    const json = { ...emptyPotentialSet().toJSON(), rpe: 11 };
    expect(PotentialSet.fromJSON(json).rpe).toBeUndefined();
  });

  it('treats a different RPE as a different set', () => {
    expect(
      emptyPotentialSet()
        .with({ rpe: 8 })
        .equals(emptyPotentialSet().with({ rpe: 9 })),
    ).toBe(false);
  });
});

describe('PotentialSet.carriedInto', () => {
  const last = (kind: 'working' | 'drop', weight: Weight) =>
    PotentialSet.of({ weight, target: { min: 12, max: 12 }, kind, set: new RecordedSet(12, tick()) });
  const next = { planTarget: { min: 10, max: 10 }, repsAreProgressed: true, fallbackUnit: 'pounds' as const };

  it('continues a working set with its weight and the target a reps rule won, unlogged', () => {
    const carried = last('working', new Weight(100, 'kilograms')).carriedInto('failure', next);

    expect([carried.kind, carried.weight, carried.target, carried.set]).toEqual([
      'failure',
      new Weight(100, 'kilograms'),
      { min: 12, max: 12 },
      undefined,
    ]);
  });

  it("opens a drop set on last time's drop weight, but on the plan's reps", () => {
    const carried = last('drop', new Weight(40, 'kilograms')).carriedInto('drop', next);

    expect([carried.weight, carried.target]).toEqual([new Weight(40, 'kilograms'), { min: 10, max: 10 }]);
  });

  it('starts a slot that changed to or from a drop set at 0 in its own unit', () => {
    expect(last('drop', new Weight(40, 'kilograms')).carriedInto('working', next).weight).toEqual(
      new Weight(0, 'kilograms'),
    );
    expect(last('working', Weight.NIL).carriedInto('drop', next).weight).toEqual(new Weight(0, 'pounds'));
  });

  it("uses the plan's reps where reps are a fixed prescription", () => {
    const carried = last('working', new Weight(100, 'kilograms')).carriedInto('working', {
      ...next,
      repsAreProgressed: false,
    });

    expect(carried.target).toEqual({ min: 10, max: 10 });
  });
});

describe('assisted recorded sets', () => {
  const kg = (value: number) => new Weight(value, 'kilograms');
  const assisted = makeWeightedBlueprint({ resistance: 'assisted' });
  const lift = (sets: [number, number][]) =>
    new RecordedWeightedExercise(
      assisted,
      sets.map(([weight, reps]) => filledPotentialSet(reps, tick(), kg(weight))),
      undefined,
    );

  it('subtracts converted assistance from recorded bodyweight and clamps each set’s volume', () => {
    const exercise = lift([
      [20, 5],
      [90, 8],
      [0, 3],
    ]);
    expect(exercise.effectiveWeight(exercise.getSet(0), kg(80))).toEqual(kg(60));
    expect(exercise.effectiveWeight(exercise.getSet(1), kg(80))).toEqual(kg(0));
    expect(exercise.effectiveWeight(exercise.getSet(0), new Weight(176.3696, 'pounds'))).toEqual(
      new Weight(132.2772, 'pounds'),
    );
    expect(exercise.totalWeightLiftedWith(kg(80))).toEqual(kg(540));
    expect(exercise.totalWeightLiftedWith(undefined)).toEqual(kg(0));
    expect(exercise.totalWeightLiftedWith(Weight.NIL)).toEqual(kg(0));
  });

  it('preserves legacy signed bodyweight loads and clamps their volume without a bodyweight', () => {
    const exercise = makeRecordedExercise(assisted.with({ resistance: 'bodyweight' }), [5], kg(-20));
    expect(exercise.getSet(0).weight).toEqual(kg(-20));
    expect(exercise.totalWeightLiftedWith(kg(80))).toEqual(kg(300));
    expect(exercise.totalWeightLiftedWith(undefined)).toEqual(kg(0));
  });

  it('clamps negative inputs in assisted working and warm-up slots', () => {
    const negative = filledPotentialSet(5, tick(), kg(-20));
    const exercise = new RecordedWeightedExercise(assisted, [negative], undefined, [negative]);
    expect(exercise.getSet(0).weight).toEqual(kg(0));
    expect(exercise.warmupSets[0]?.weight).toEqual(kg(0));
  });

  it('picks the lowest assistance, breaks a tie by reps, and carries that load to straight sets', () => {
    const exercise = lift([
      [15, 5],
      [20, 10],
      [15, 6],
    ]);
    expect(exercise.bestSetIndex).toBe(2);
    expect(exercise.carriedInto(assisted, 'kilograms').potentialSets.map((set) => set.weight)).toEqual([
      kg(15),
      kg(15),
      kg(15),
    ]);
  });

  it('shifts a pyramid to the lowest logged assistance while preserving its gaps and clamping at zero', () => {
    const pyramid = assisted.with({
      plannedSets: [12, 10, 8].map((reps) => ({ kind: 'working', reps: { min: reps, max: reps } })),
    });
    const exercise = lift([
      [30, 12],
      [20, 10],
      [5, 8],
      [0, 8],
    ]).withSet(2, (set) => set.with({ set: undefined }));
    const carried = exercise.carriedInto(pyramid, 'kilograms');
    expect(carried.potentialSets.map((set) => set.weight)).toEqual([kg(10), kg(0), kg(0)]);
  });
});
