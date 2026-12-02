import { describe, expect, it } from 'vitest';
import { LocalDate } from '@js-joda/core';
import { configureStore } from '@reduxjs/toolkit';
import { Weight } from '@/models/weight';
import { ProgramBlueprint, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { makeWeightedBlueprint } from '@/models/session-models/__test__/helpers';
import { diffSessionBlueprints, PlanDiff } from '@/models/blueprint-diff';
import { EmptySession } from '@/models/session-models';
import programReducer, {
  addProgramSession,
  setProgramSession,
  clearPendingPlanDiff,
  moveSessionBlueprintDownInProgram,
  moveSessionBlueprintUpInProgram,
  removeSessionFromProgram,
  restoreDeletedRoutine,
  reopenPendingPlanDiff,
  savePlan,
  setPendingPlanDiff,
  selectProgramSession,
  selectProgramSessionExercise,
  updateProgram,
} from '@/store/program';

const PLAN_A = 'plan-a';
const PLAN_B = 'plan-b';

function makeStore() {
  const store = configureStore({
    reducer: { program: programReducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }),
  });
  const plan = (name: string) =>
    new ProgramBlueprint(
      name,
      ['Workout A', 'Workout B'].map(
        (sessionName) =>
          new SessionBlueprint(
            sessionName,
            [makeWeightedBlueprint({ name: 'Squat' }), makeWeightedBlueprint({ name: 'Bench' })],
            '',
          ),
      ),
      LocalDate.of(2026, 8, 6),
    );
  store.dispatch(savePlan({ programId: PLAN_A, programBlueprint: plan('Plan A') }));
  store.dispatch(savePlan({ programId: PLAN_B, programBlueprint: plan('Plan B') }));
  return store;
}

type Store = ReturnType<typeof makeStore>;

function sessionNames(store: Store, programId: string) {
  return store.getState().program.savedPrograms[programId]!.sessions.map((s) => s.name);
}

describe('updateProgram', () => {
  // Two workout editor screens can be open at once, one per navigation stack, and both edit the plan
  // directly. Nothing either dispatches may reach a plan or workout other than the one it names.
  it('applies the edit to the plan it names', () => {
    const store = makeStore();

    store.dispatch(
      updateProgram({
        programId: PLAN_A,
        update: (program) => program.withSession(1, (session) => session.withName('Leg Day')),
      }),
    );

    expect(sessionNames(store, PLAN_A)).toEqual(['Workout A', 'Leg Day']);
    expect(sessionNames(store, PLAN_B)).toEqual(['Workout A', 'Workout B']);
  });

  it('leaves the other plan alone when a workout is added', () => {
    const store = makeStore();

    store.dispatch(
      updateProgram({
        programId: PLAN_B,
        update: (program) => program.withAddedSession(new SessionBlueprint('Workout C', [], '')),
      }),
    );

    expect(sessionNames(store, PLAN_B)).toEqual(['Workout A', 'Workout B', 'Workout C']);
    expect(sessionNames(store, PLAN_A)).toEqual(['Workout A', 'Workout B']);
  });

  it('ignores an edit to a plan that no longer exists', () => {
    const store = makeStore();

    store.dispatch(
      updateProgram({
        programId: 'deleted-plan',
        update: (program) => program.withName('Nowhere'),
      }),
    );

    expect(Object.keys(store.getState().program.savedPrograms)).toEqual([PLAN_A, PLAN_B]);
    expect(sessionNames(store, PLAN_A)).toEqual(['Workout A', 'Workout B']);
  });

  it('replaces the plan rather than mutating it, so subscribers see the change', () => {
    const store = makeStore();
    const before = store.getState().program.savedPrograms[PLAN_A]!;

    store.dispatch(
      updateProgram({
        programId: PLAN_A,
        update: (program) => program.withSession(0, (session) => session.withNotes('heavy')),
      }),
    );

    expect(store.getState().program.savedPrograms[PLAN_A]).not.toBe(before);
    expect(before.sessions[0]!.notes).toBe('');
  });
});

describe('selectProgramSession', () => {
  it('reads the workout at the given index of the given plan', () => {
    const store = makeStore();
    store.dispatch(
      updateProgram({
        programId: PLAN_B,
        update: (program) => program.withSession(0, (session) => session.withName('Leg Day')),
      }),
    );

    expect(selectProgramSession(store.getState(), { programId: PLAN_B, sessionIndex: 0 })?.name).toBe('Leg Day');
    expect(selectProgramSession(store.getState(), { programId: PLAN_A, sessionIndex: 0 })?.name).toBe('Workout A');
  });

  it('is undefined for a workout or plan that does not exist', () => {
    const store = makeStore();

    expect(selectProgramSession(store.getState(), { programId: PLAN_A, sessionIndex: 9 })).toBeUndefined();
    expect(selectProgramSession(store.getState(), { programId: 'nope', sessionIndex: 0 })).toBeUndefined();
  });

  it('reads a single exercise, and is undefined past the end', () => {
    const store = makeStore();
    const location = { programId: PLAN_A, sessionIndex: 1 };

    expect(selectProgramSessionExercise(store.getState(), { ...location, exerciseIndex: 1 })?.name).toBe('Bench');
    expect(selectProgramSessionExercise(store.getState(), { ...location, exerciseIndex: 2 })).toBeUndefined();
  });
});

describe('pending plan diff', () => {
  const planDiff = (): PlanDiff => ({
    type: 'add',
    programId: PLAN_A,
    diff: diffSessionBlueprints(
      EmptySession.blueprint,
      new SessionBlueprint('Push', [makeWeightedBlueprint({ name: 'Bench' })], ''),
    ),
  });

  it('keeps the unticked rows of a reopened diff until a new one is set', () => {
    const store = makeStore();
    const diff = planDiff();

    store.dispatch(reopenPendingPlanDiff({ planDiff: diff, unticked: ['a'] }));
    expect(store.getState().program.pendingPlanDiffUnticked).toEqual(['a']);

    store.dispatch(setPendingPlanDiff(planDiff()));
    expect(store.getState().program.pendingPlanDiffUnticked).toBeUndefined();
  });

  // Undo reopens the sheet while the one it replaces may still be closing.
  it('is cleared only by the sheet that showed it', () => {
    const store = makeStore();
    const closing = planDiff();
    const reopened = { ...closing };
    store.dispatch(setPendingPlanDiff(closing));
    store.dispatch(reopenPendingPlanDiff({ planDiff: reopened, unticked: [] }));

    store.dispatch(clearPendingPlanDiff(closing));
    expect(store.getState().program.pendingPlanDiff).toBe(reopened);

    store.dispatch(clearPendingPlanDiff(reopened));
    expect(store.getState().program.pendingPlanDiff).toBeUndefined();
  });
});

it('moves and removes content-identical routines independently by ID', () => {
  const store = makeStore();
  const first = new SessionBlueprint('Leg day', [makeWeightedBlueprint({ name: 'Squat' })], '', undefined, 'first');
  const second = first.with({ id: 'second' });
  const third = first.with({ id: 'third', name: 'Upper body' });
  store.dispatch(
    savePlan({
      programId: PLAN_A,
      programBlueprint: new ProgramBlueprint('Plan A', [first, second, third], LocalDate.now()),
    }),
  );
  const ids = () => store.getState().program.savedPrograms[PLAN_A]?.sessions.map((session) => session.id);

  store.dispatch(moveSessionBlueprintDownInProgram({ programId: PLAN_A, sessionBlueprint: second }));
  expect(ids()).toEqual(['first', 'third', 'second']);
  store.dispatch(moveSessionBlueprintUpInProgram({ programId: PLAN_A, sessionBlueprint: second }));
  expect(ids()).toEqual(['first', 'second', 'third']);
  store.dispatch(removeSessionFromProgram({ programId: PLAN_A, sessionBlueprint: second }));
  expect(ids()).toEqual(['first', 'third']);
});

it('preserves adaptive identity on rename and step edits and isolates independent routine copies', () => {
  const store = makeStore();
  const kg = (n: number) => new Weight(n, 'kilograms');
  const program = () => store.getState().program.savedPrograms[PLAN_A]!;
  const routine = () => program().sessions[0]!;
  const adaptive = (r: SessionBlueprint) => (r.exercises[0] as WeightedExerciseBlueprint).adaptiveProgression!;
  const save = (r: SessionBlueprint) =>
    store.dispatch(setProgramSession({ programId: PLAN_A, sessionIndex: 0, sessionBlueprint: r }));
  const exercise = makeWeightedBlueprint({ name: 'Squat' }).with({
    adaptiveProgression: { slotId: 'enabled', baselineId: 'baseline', startingWeight: kg(60), increment: kg(2.5) },
  });
  save(routine().withExercise(0, exercise));
  const first = adaptive(routine());
  save(
    routine()
      .withName('Squat day')
      .withExercise(0, exercise.with({ adaptiveProgression: { ...first, increment: kg(5) } })),
  );
  expect(adaptive(routine())).toMatchObject({ slotId: first.slotId, baselineId: first.baselineId });
  save(routine().withExercise(0, exercise.with({ adaptiveProgression: { ...first, startingWeight: kg(65) } })));
  expect(adaptive(routine()).slotId).toBe(first.slotId);
  expect(adaptive(routine()).baselineId).not.toBe(first.baselineId);
  store.dispatch(addProgramSession({ programId: PLAN_A, sessionBlueprint: routine() }));
  expect(adaptive(program().sessions.at(-1)!).slotId).not.toBe(first.slotId);
  const deleted = routine();
  store.dispatch(removeSessionFromProgram({ programId: PLAN_A, sessionBlueprint: deleted }));
  save(routine().withName('Edited during Undo'));
  const undo = restoreDeletedRoutine({ programId: PLAN_A, sessionIndex: 0, routine: deleted });
  store.dispatch(undo);
  store.dispatch(undo);
  expect(program().sessions[0]).toBe(deleted);
  expect(program().sessions[1]?.name).toBe('Edited during Undo');
  expect(program().sessions.length).toBe(3);
  store.dispatch(savePlan({ programId: 'copy', programBlueprint: program() }));
  expect(adaptive(store.getState().program.savedPrograms['copy']!.sessions[0]!).slotId).not.toBe(first.slotId);
});

it('matches normalized unlinked movements and rechecks slot eligibility across a baseline change', () => {
  const store = makeStore();
  const saved = () => store.getState().program.savedPrograms[PLAN_A]!.sessions[0]!;
  const save = (exercise: WeightedExerciseBlueprint) => {
    store.dispatch(
      setProgramSession({ programId: PLAN_A, sessionIndex: 0, sessionBlueprint: saved().withExercise(0, exercise) }),
    );
    return saved().exercises[0] as WeightedExerciseBlueprint;
  };
  const enabled = save(
    makeWeightedBlueprint({ name: 'Bench Press' }).with({
      adaptiveProgression: {
        slotId: 'enable',
        baselineId: 'start',
        startingWeight: new Weight(60, 'kilograms'),
        increment: new Weight(5, 'kilograms'),
      },
    }),
  );
  const config = enabled.adaptiveProgression!;
  expect(save(enabled.with({ name: 'bench presses' })).adaptiveProgression).toEqual(config);
  const squat = save(enabled.with({ name: 'Squat', adaptiveProgression: { ...config, baselineId: 'edited' } }));
  expect(squat.adaptiveProgression!.slotId).not.toBe(config.slotId);
  expect(squat.adaptiveProgression!.baselineId).not.toBe(config.baselineId);
  const linked = save(squat.with({ exerciseId: 'catalog-squat' }));
  expect(linked.adaptiveProgression).toEqual(squat.adaptiveProgression);
  expect(save(linked.with({ name: 'Back Squat' })).adaptiveProgression).toEqual(linked.adaptiveProgression);
  const bodyweight = save(linked.with({ resistance: 'bodyweight' }));
  expect(bodyweight.adaptiveProgression?.slotId).toBe(linked.adaptiveProgression?.slotId);
  expect(bodyweight.adaptiveProgression?.baselineId).not.toBe(linked.adaptiveProgression?.baselineId);
  expect(
    save(
      bodyweight.with({
        resistance: 'none',
        adaptiveProgression: { ...bodyweight.adaptiveProgression!, baselineId: 'other' },
      }),
    ).adaptiveProgression,
  ).toBeUndefined();
});
