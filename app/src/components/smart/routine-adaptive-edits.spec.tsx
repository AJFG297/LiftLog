import { LocalDate } from '@js-joda/core';
import { configureStore } from '@reduxjs/toolkit';
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { type ComponentProps, type PropsWithChildren } from 'react';
import { Provider } from 'react-redux';
import { afterEach, expect, it, vi } from 'vitest';
import { diffSessionBlueprints } from '@/models/blueprint-diff';
import { ProgramBlueprint, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { makeWeightedBlueprint } from '@/models/session-models/__test__/helpers';
import type { RootState } from '@/store';
import { Weight } from '@/models/weight';
import programReducer, { setPendingPlanDiff, setSavedPlans } from '@/store/program';
import { exerciseEditAt, updateExerciseEdit, useOwnedExerciseEdit } from './exercise-edit-draft';
import type { ExerciseEditorSheet } from './exercise-editor-sheet';
import { RoutineExerciseEditor } from './routine-exercise-editor';
import { SessionDiffSaveEditor, useUndoRoutineUpdate } from './session-diff-save';

vi.mock('@/store', async () => {
  const { useStore, useSelector } = await import('react-redux');
  return {
    useAppSelector: useSelector,
    useAppStore: useStore,
    useAppSelectorWithArg: <A, R>(selector: (s: RootState, a: A) => R, a: A) =>
      useSelector((s: RootState) => selector(s, a)),
  };
});
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }));
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  View: 'div',
  ScrollView: 'div',
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('@tolgee/react', () => ({ useTranslate: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/useAppTheme', () => ({ useAppTheme: () => ({ tokens: {} }), spacing: {} }));
vi.mock('@/hooks/useBackWhenGone', () => ({ useBackWhenGone: () => {} }));
vi.mock('@/components/presentation/foundation/menu', () => ({ default: () => null }));
vi.mock('@/components/presentation/foundation/action-button', () => ({
  ActionButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button onClick={onPress}>{label}</button>
  ),
}));
vi.mock('@/components/presentation/foundation/ms-icon-source', () => ({ MsIconSrc: () => null }));
vi.mock('@/components/presentation/foundation/round-icon-button', () => ({ RoundIconButton: () => null }));
vi.mock('@/components/presentation/foundation/surface-text', () => ({ SurfaceText: () => null }));
vi.mock('@/components/presentation/foundation/toast', () => ({ useToast: () => null }));
vi.mock('@/components/presentation/summary/routine-change-row', () => ({ RoutineChangeRow: () => null }));
const sheetOpened = vi.hoisted(() => vi.fn<(editId: string) => void>());
vi.mock('./exercise-editor-sheet', () => ({
  ExerciseEditorSheet(props: ComponentProps<typeof ExerciseEditorSheet>) {
    sheetOpened(useOwnedExerciseEdit(props.exercise, props.onChange).editId);
    return null;
  },
}));

afterEach(cleanup);

const kg = (value: number) => new Weight(value, 'kilograms');
const config = { slotId: 'original slot', baselineId: 'original baseline', startingWeight: kg(60), increment: kg(5) };
const bench = makeWeightedBlueprint({ name: 'Bench Press' });

function fixture(exercise: WeightedExerciseBlueprint) {
  const store = configureStore({
    reducer: { program: programReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  const routine = new SessionBlueprint('Push', [exercise], '', undefined, 'routine');
  const program = new ProgramBlueprint('Plan', [routine], LocalDate.of(2026, 1, 1));
  store.dispatch(setSavedPlans({ plan: program }));
  const saved = () => store.getState().program.savedPrograms.plan!.sessions[0]!;
  const wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;
  return { store, saved, wrapper };
}

it.each(['enable', 'review'])('keeps the saved slot and baseline through repeated direct edits after %s', (mode) => {
  const { saved, wrapper } = fixture(mode === 'review' ? bench.with({ adaptiveProgression: config }) : bench);
  render(<RoutineExerciseEditor programId="plan" sessionIndex={0} exerciseIndex={0} />, { wrapper });
  const [id] = sheetOpened.mock.lastCall!;
  function edit(update: (exercise: WeightedExerciseBlueprint) => WeightedExerciseBlueprint) {
    act(() => updateExerciseEdit(id, (exercise) => update(exercise as WeightedExerciseBlueprint)));
    expect(exerciseEditAt(id)).toBe(saved().exercises[0]);
    return (saved().exercises[0] as WeightedExerciseBlueprint).adaptiveProgression!;
  }
  const first = edit((ex) => ex.with({ adaptiveProgression: { ...config, startingWeight: kg(55) } }));
  expect(first.baselineId).not.toBe(config.baselineId);
  if (mode === 'review') expect(first.slotId).toBe(config.slotId);
  expect(edit((ex) => ex.with({ notes: 'Pause' }))).toEqual(first);
  expect(edit((ex) => ex.with({ adaptiveProgression: { ...ex.adaptiveProgression!, increment: kg(2.5) } }))).toEqual({
    ...first,
    increment: kg(2.5),
  });
  const next = edit((ex) => ex.withSets(2));
  expect(next.slotId).toBe(first.slotId);
  expect(next.baselineId).not.toBe(first.baselineId);
  expect(edit((ex) => ex.with({ notes: 'Again' }))).toEqual(next);
});

it.each(['remove', 'swap'])('restores the original adaptive slot on summary receipt Undo after %s', (operation) => {
  const exercise = bench.with({ adaptiveProgression: config });
  const { store, saved, wrapper } = fixture(exercise);
  const exercises = operation === 'remove' ? [] : [makeWeightedBlueprint({ name: 'Fly' })];
  const planDiff = {
    type: 'diff' as const,
    sessionIndex: 0,
    programId: 'plan',
    diff: diffSessionBlueprints(saved(), saved().with({ exercises })),
  };
  store.dispatch(setPendingPlanDiff(planDiff));
  const view = render(<SessionDiffSaveEditor overSummary />, { wrapper });
  fireEvent.click(view.getByRole('button', { name: 'finish.update_routine.apply.button' }));
  expect(saved().exercises.map((ex) => ex.name)).toEqual(exercises.map((ex) => ex.name));
  view.unmount();
  const receipt = store.getState().program.routineUpdateReceipt!;
  const undo = renderHook(useUndoRoutineUpdate, { wrapper });
  act(() => undo.result.current(receipt.undo!));
  expect(saved().exercises[0]).toBe(exercise);
  expect(store.getState().program.routineUpdateReceipt).toBeUndefined();
  expect(store.getState().program.pendingPlanDiff?.diff.originalSession).toBe(planDiff.diff.originalSession);
});
