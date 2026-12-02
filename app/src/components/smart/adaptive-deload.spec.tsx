import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { LocalDate } from '@js-joda/core';
import { expect, it } from 'vitest';
import { ProgramBlueprint, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { DEFAULT_BAR_WEIGHT, DEFAULT_PLATES } from '@/models/plates';
import { openAdaptiveExercise } from '@/models/session-models/adaptive-progression';
import { stubDescriptor } from '@/models/exercise-resolver';
import { Weight } from '@/models/weight';
import programReducer, { setSavedPlans } from '@/store/program';
import { applyAdaptiveDeload, deloadWeightFor } from './adaptive-deload';
import { openRoutineDraft, routineDraftAt, updateRoutineDraft, useOwnedRoutineDraft } from './routine-draft';

const kg = (amount: number) => new Weight(amount, 'kilograms');
const location = { programId: 'plan', sessionIndex: 0 };
const config = { slotId: 'slot', baselineId: 'baseline', startingWeight: kg(54), increment: kg(2.5) };
const exercise = WeightedExerciseBlueprint.of({ name: 'Bench Press', adaptiveProgression: config });
const routine = new SessionBlueprint('Push', [exercise], '', undefined, 'routine');
const assignment = {
  ...openAdaptiveExercise(exercise, [], 'kilograms')!.adaptiveAssignment!,
  reason: 'repeatedMiss' as const,
  weight: kg(60),
};
const options = {
  availablePlates: { ...DEFAULT_PLATES, kilograms: [5, 1], confirmedUnits: ['kilograms' as const] },
  barWeight: DEFAULT_BAR_WEIGHT,
  catalog: { [exercise.exerciseId]: { ...stubDescriptor('Bench Press'), equipment: 'barbell' as const } },
};

function fixture(savedRoutine = routine) {
  const store = configureStore({
    reducer: { program: programReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(setSavedPlans({ plan: new ProgramBlueprint('Plan', [savedRoutine], LocalDate.of(2026, 1, 1)) }));
  const saved = () => store.getState().program.savedPrograms.plan!.sessions[0]!;
  return { store, saved };
}

it('uses the confirmed plate grid and resets the saved baseline even at the original starting load', () => {
  const { store, saved } = fixture();
  const weight = deloadWeightFor(exercise, assignment, options)!;
  expect(weight).toEqual(kg(54));
  expect(applyAdaptiveDeload(store, location, routine, assignment, weight)).toBe('saved');
  const next = saved().exercises[0];
  expect(next).toBeInstanceOf(WeightedExerciseBlueprint);
  if (!(next instanceof WeightedExerciseBlueprint)) throw new Error('Missing saved exercise');
  expect(next.adaptiveProgression?.baselineId).not.toBe(config.baselineId);
  expect(next).toMatchObject({
    adaptiveProgression: {
      slotId: config.slotId,
      startingWeight: kg(54),
    },
  });
  expect(applyAdaptiveDeload(store, location, routine, assignment, weight)).toBeUndefined();
});

it('updates a compatible draft by slot after it has moved, preserving its other edits', () => {
  const { store, saved } = fixture();
  const other = WeightedExerciseBlueprint.of({ name: 'Fly' });
  const draft = routine.with({ exercises: [other, exercise.with({ notes: 'Pause' })] });
  const owner = renderHook(() =>
    useOwnedRoutineDraft(location, () => ({ ...openRoutineDraft(draft), original: routine })),
  );
  try {
    act(() => expect(applyAdaptiveDeload(store, location, routine, assignment, kg(52.5))).toBe('draft'));
    expect(saved()).toBe(routine);
    expect(routineDraftAt(location)?.routine.exercises).toMatchObject([
      { name: 'Fly' },
      { notes: 'Pause', adaptiveProgression: { slotId: config.slotId, startingWeight: kg(52.5) } },
    ]);
    const updated = routineDraftAt(location)?.routine.exercises[1];
    if (!(updated instanceof WeightedExerciseBlueprint)) throw new Error('Missing draft exercise');
    expect(updated.adaptiveProgression?.baselineId).not.toBe(config.baselineId);
  } finally {
    owner.unmount();
  }
});

it('routes to the open draft if it already has a different starting load', () => {
  const { store, saved } = fixture();
  const owner = renderHook(() => useOwnedRoutineDraft(location, () => openRoutineDraft(routine)));
  try {
    act(() =>
      updateRoutineDraft(location, (session) =>
        session.withExercise(0, exercise.with({ adaptiveProgression: { ...config, startingWeight: kg(65) } })),
      ),
    );
    const draft = routineDraftAt(location);
    expect(applyAdaptiveDeload(store, location, routine, assignment, kg(54))).toBe('openDraft');
    expect(routineDraftAt(location)).toBe(draft);
    expect(saved()).toBe(routine);
  } finally {
    owner.unmount();
  }
});

it('saves an assisted deload only when it increases assistance', () => {
  const assisted = exercise.with({ resistance: 'assisted' });
  const assistedRoutine = routine.with({ exercises: [assisted] });
  const issued = { ...assignment, weight: kg(20) };
  const { store, saved } = fixture(assistedRoutine);
  const weight = deloadWeightFor(assisted, issued, options)!;
  expect(weight).toEqual(kg(22.5));
  expect(applyAdaptiveDeload(store, location, assistedRoutine, issued, kg(17.5))).toBeUndefined();
  expect(applyAdaptiveDeload(store, location, assistedRoutine, issued, weight)).toBe('saved');
  const savedExercise = saved().exercises[0];
  expect(savedExercise).toMatchObject({
    resistance: 'assisted',
    adaptiveProgression: { startingWeight: kg(22.5), slotId: config.slotId },
  });
  if (!(savedExercise instanceof WeightedExerciseBlueprint)) throw new Error('Expected a weighted exercise');
  expect(savedExercise.adaptiveProgression?.baselineId).not.toBe(config.baselineId);
  expect(openAdaptiveExercise(savedExercise, [], 'kilograms')?.adaptiveAssignment).toMatchObject({
    reason: 'starting',
    weight: kg(22.5),
  });
});
