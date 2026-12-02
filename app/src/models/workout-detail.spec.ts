import { describe, expect, it } from 'vitest';
import { LocalDate, OffsetDateTime } from '@js-joda/core';
import { SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { PotentialSet, RecordedSet, RecordedWeightedExercise, Session } from '@/models/session-models';
import { makeWeightedBlueprint } from '@/models/session-models/__test__/helpers';
import { Rpe } from '@/models/session-models/rpe';
import { openAdaptiveExercise } from '@/models/session-models/adaptive-progression';
import { sessionWithExerciseEdited } from '@/models/session-models/carry-over';
import { withSetKind } from '@/models/session-models/set-entry';
import { Weight } from '@/models/weight';
import {
  DetailSetRow,
  repeatBlueprint,
  routineFromSession,
  sessionSetRows,
  uniqueRoutineName,
} from '@/models/workout-detail';
import { RecordLedger, sessionRecords } from '@/store/stats/personal-records';
import { SessionService } from '@/services/session-service';

const kg = (n: number) => new Weight(n, 'kilograms');
const at = OffsetDateTime.parse('2026-09-23T18:04:00Z');
const bench = makeWeightedBlueprint({
  name: 'Bench Press',
  exerciseId: 'bench-press',
  sets: 3,
  repsConfig: { type: 'fixed', reps: 5 },
});
const press = makeWeightedBlueprint({
  name: 'Overhead Press',
  exerciseId: 'overhead-press',
  sets: 2,
  repsConfig: { type: 'fixed', reps: 8 },
});
// This week's routine warms up before the bench.
const benchWithWarmup = bench.with({ warmupSets: [{ load: undefined, reps: 8 }] });
const fly = makeWeightedBlueprint({ name: 'Cable Fly', exerciseId: 'cable-fly', sets: 1 });

function slot(weight: number, reps: number | undefined, kind: PotentialSet['kind'] = 'working', rpe?: Rpe) {
  return PotentialSet.of({
    weight: kg(weight),
    kind,
    rpe,
    set: reps === undefined ? undefined : RecordedSet.of({ repsCompleted: reps, completionDateTime: at }),
  });
}

/** Each set chasing the target its plan gives it, as a workout started from the plan does. */
function exercise(blueprint: WeightedExerciseBlueprint, sets: PotentialSet[], warmups: PotentialSet[] = []) {
  const targeted = sets.map((set, index) => set.with({ target: blueprint.repsTargetForSet(index) }));
  return new RecordedWeightedExercise(blueprint, targeted, undefined).with({ warmupSets: warmups });
}

function workout(id: string, day: number, exercises: RecordedWeightedExercise[]) {
  return new Session(
    id,
    new SessionBlueprint(
      'Push',
      exercises.map((x) => x.blueprint),
      'Chest first',
    ),
    exercises,
    LocalDate.of(2026, 9, day),
    undefined,
    undefined,
    { feel: 'good', note: 'Felt strong' },
  );
}

const lastWeek = workout('last-week', 16, [
  exercise(bench, [slot(80, 5), slot(80, 5), slot(80, 5)]),
  exercise(press, [slot(50, 5), slot(50, 5)]),
]);

// The third bench set was turned into a drop set during the workout, and the fly was added to it, through
// the same edits the workout screen makes, so the session's plan follows its sets.
const benchWithDrop = withSetKind(
  { exercise: exercise(benchWithWarmup, [slot(90, 5), slot(90, 5), slot(70, 8)], [slot(60, 8, 'warmup')]), drafts: {} },
  { list: 'working', index: 2 },
  'drop',
).exercise;
const today = workout('today', 23, [
  benchWithDrop,
  exercise(press, [slot(50, 8, 'working', 8), slot(50, 7, 'working', 9.5)]),
]).withAddedExercise(RecordedWeightedExercise.empty(fly, 'kilograms'));

function describeRows(rows: DetailSetRow[] | undefined) {
  return rows?.map((row) => ({
    label: row.label.kind === 'working' ? String(row.label.number) : row.label.kind,
    weight: row.weight.value.toNumber(),
    reps: row.reps,
    rpe: row.rpe,
    oneRepMax: row.oneRepMax?.value.decimalPlaces(2).toNumber(),
    pr: row.pr,
  }));
}

describe('routineFromSession', () => {
  it("keeps the workout's exercises and sets as they ended up, under the new name", () => {
    const routine = routineFromSession(today, 'Push 2');

    expect(routine.name).toBe('Push 2');
    expect(routine.notes).toBe('Chest first');
    expect(
      routine.exercises.map((x) => ({
        name: x.name,
        exerciseId: x.exerciseId,
        warmups: x.type === 'WeightedExerciseBlueprint' ? x.warmupSets.map((s) => s.reps) : [],
        sets: x.type === 'WeightedExerciseBlueprint' ? x.plannedSets.map((s) => `${s.kind} ${s.reps.min}`) : [],
      })),
    ).toEqual([
      { name: 'Bench Press', exerciseId: 'bench-press', warmups: [8], sets: ['working 5', 'working 5', 'drop 5'] },
      { name: 'Overhead Press', exerciseId: 'overhead-press', warmups: [], sets: ['working 8', 'working 8'] },
      { name: 'Cable Fly', exerciseId: 'cable-fly', warmups: [], sets: ['working 10'] },
    ]);
  });

  it('plans a warm-up at the weight it was logged at, not the one the plan kept', () => {
    // Set 3 was turned into a warm-up at 40 kg, which the plan keeps, then lightened to 20 kg and logged.
    const turned = withSetKind(
      { exercise: exercise(bench, [slot(40, 5), slot(40, 5), slot(40, undefined)]), drafts: {} },
      { list: 'working', index: 2 },
      'warmup',
    ).exercise;
    const done = turned.withWarmupWeight(0, kg(20)).withWarmupRepCount(0, 8, at);
    const routine = routineFromSession(workout('turned', 23, [done]), 'Push 2');

    expect(turned.blueprint.warmupSets[0]?.load).toEqual({ type: 'absolute', weight: kg(40) });
    expect((routine.exercises[0] as WeightedExerciseBlueprint).warmupSets.map((w) => w.load)).toEqual([
      { type: 'absolute', weight: kg(20) },
    ]);
  });

  it('keeps a warm-up done as planned, one not logged, and a percentage', () => {
    const planned = bench.with({
      warmupSets: [
        { load: { type: 'absolute', weight: kg(40) }, reps: 8 },
        { load: { type: 'absolute', weight: kg(50) }, reps: 5 },
        { load: { type: 'percent', percent: 80 }, reps: 3 },
      ],
    });
    const done = exercise(
      planned,
      [slot(100, 5)],
      [slot(40, 8, 'warmup'), slot(30, undefined, 'warmup'), slot(70, 3, 'warmup')],
    );
    const routine = routineFromSession(workout('as-planned', 23, [done]), 'Push 2');

    expect((routine.exercises[0] as WeightedExerciseBlueprint).warmupSets).toEqual(planned.warmupSets);
  });

  it('leaves out an exercise removed during the workout', () => {
    const routine = routineFromSession(today.withRemovedExercise(1), 'Push 2');

    expect(routine.exercises.map((x) => x.name)).toEqual(['Bench Press', 'Cable Fly']);
  });
});

it('compares edited targets to the opening assignment when repeating an older saved workout', () => {
  const planned = bench.with({
    adaptiveProgression: { slotId: 'bench', baselineId: 'original', startingWeight: kg(60), increment: kg(5) },
  });
  const json = openAdaptiveExercise(planned, [], 'kilograms')!.toJSON();
  delete json.adaptiveAssignment!.plannedWorkingSetIds;
  const session = workout('legacy', 23, [RecordedWeightedExercise.fromJSON(json)]);
  const repeated = (s: Session) => repeatBlueprint(s).exercises[0] as WeightedExerciseBlueprint;
  expect(repeated(session).adaptiveProgression).toEqual(planned.adaptiveProgression);
  for (const edit of [planned.withSets(2), planned.with({ repsConfig: { type: 'fixed', reps: 6 } })]) {
    const changed = sessionWithExerciseEdited(session, 0, edit, { latest: {}, unit: 'kilograms' });
    const again = repeated(changed);
    expect(again.plannedSets).toEqual(edit.plannedSets);
    expect(again.adaptiveProgression!.baselineId).not.toBe('original');
    expect(again.adaptiveProgression!.slotId).toBe('bench');
  }
});

it.each(['drop', 'myo'] as const)(
  'repeats a planned %s set and resets the baseline only for counted set edits',
  (kind) => {
    const extra = { kind, reps: { min: 15, max: 15 } };
    const planned = bench.with({
      plannedSets: [...bench.plannedSets, extra],
      adaptiveProgression: { slotId: 'bench', baselineId: 'original', startingWeight: kg(60), increment: kg(5) },
    });
    const session = workout('adaptive-extra', 23, [openAdaptiveExercise(planned, [], 'kilograms')!]);
    const repeated = (s: Session) => repeatBlueprint(s).exercises[0];
    expect(repeated(session)).toMatchObject({
      plannedSets: planned.plannedSets,
      adaptiveProgression: planned.adaptiveProgression,
    });
    for (const countedSets of [bench.plannedSets.slice(0, 2), bench.withSets(4).plannedSets]) {
      const edit = planned.with({ plannedSets: [...countedSets, extra] });
      const changed = sessionWithExerciseEdited(session, 0, edit, { latest: {}, unit: 'kilograms' });
      const again = repeated(changed);
      if (!(again instanceof WeightedExerciseBlueprint)) throw new Error('Expected bench');
      expect(again.plannedSets).toEqual(edit.plannedSets);
      expect(again.adaptiveProgression?.slotId).toBe('bench');
      expect(again.adaptiveProgression?.baselineId).not.toBe('original');
    }
  },
);

describe('SessionService.repeatSession', () => {
  it('starts the workout as it ended up that day afresh, with nothing logged', async () => {
    const service = new SessionService(
      {} as never,
      () => ({ settings: { useImperialUnits: false }, storedSessions: { latestExercises: {} } }) as never,
    );
    const again = await service.repeatSession(today.with({ bodyweight: kg(80) }));

    expect(again.id).not.toBe(today.id);
    expect(again.reflection).toBeUndefined();
    expect(again.bodyweight).toEqual(kg(80));
    expect(again.blueprint.name).toBe('Push');
    expect(again.blueprint.notes).toBe('Chest first');
    expect(again.isStarted).toBe(false);
    expect(
      again.recordedExercises.map((x) =>
        x instanceof RecordedWeightedExercise
          ? [x.blueprint.name, x.warmupSets.length, x.potentialSets.map((s) => `${s.kind} ${s.target.min}`)]
          : [],
      ),
    ).toEqual([
      ['Bench Press', 1, ['working 5', 'working 5', 'drop 5']],
      ['Overhead Press', 0, ['working 8', 'working 8']],
      ['Cable Fly', 0, ['working 10']],
    ]);
  });
});

describe('uniqueRoutineName', () => {
  it('keeps a free name and numbers a taken one from 2', () => {
    expect(uniqueRoutineName('Push', ['Pull', 'Legs'])).toBe('Push');
    expect(uniqueRoutineName('Push', ['Push', 'Push 2'])).toBe('Push 3');
  });
});

/** The bests after `earlier`, as `WorkoutRepository.bestsBefore` reads them from the tables. */
function bestsAfter(earlier: Session) {
  const ledger = new RecordLedger();
  ledger.add(earlier);
  return ledger.bests;
}

describe('sessionSetRows', () => {
  it('lists logged sets with labels, RPE, e1RM and the set that set each record', () => {
    const rows = sessionSetRows(today, sessionRecords(today, bestsAfter(lastWeek)));

    expect(rows.map(describeRows)).toEqual([
      [
        { label: 'warmup', weight: 60, reps: 8, rpe: undefined, oneRepMax: undefined, pr: false },
        // Heavier than last week's 80: a heaviest-weight record, tagged on the first set to reach it.
        { label: '1', weight: 90, reps: 5, rpe: undefined, oneRepMax: 105, pr: true },
        { label: '2', weight: 90, reps: 5, rpe: undefined, oneRepMax: 105, pr: false },
        { label: 'drop', weight: 70, reps: 8, rpe: undefined, oneRepMax: undefined, pr: false },
      ],
      [
        // Same weight, more reps: an estimated one-rep max record.
        { label: '1', weight: 50, reps: 8, rpe: 8, oneRepMax: 63.33, pr: true },
        { label: '2', weight: 50, reps: 7, rpe: 9.5, oneRepMax: 61.67, pr: false },
      ],
      [],
    ]);
  });

  it('tags nothing when there is no earlier workout to beat', () => {
    const rows = sessionSetRows(lastWeek, sessionRecords(lastWeek, new Map()));

    expect(rows.flatMap((x) => x ?? []).filter((row) => row.pr)).toEqual([]);
  });
});
