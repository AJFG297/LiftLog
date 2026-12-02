import { cleanup, fireEvent, render } from '@testing-library/react';
import type { PropsWithChildren, ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import BigNumber from 'bignumber.js';
import { makeSession, makeRecordedExercise, makeWeightedBlueprint } from '@/models/session-models/__test__/helpers';
import { Weight } from '@/models/weight';
import { useState } from 'react';
import { ProgressionRule, type WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { nextRecordedExercise } from '@/models/session-models/carry-over';
import { createAdaptiveProgression } from '@/models/session-models/adaptive-progression';
import { suggestedStartingLoad } from './adaptive-editor';
import { ProgressionSheetContent } from './progression-sheet';
import { RoutineProgressionEditor } from './routine-progression-editor';

vi.mock('react-native', () => ({
  View: ({ children, testID }: PropsWithChildren<{ testID?: string }>) => <div data-testid={testID}>{children}</div>,
  Pressable: ({
    children,
    onPress,
    testID,
    accessibilityRole,
    accessibilityState,
    accessibilityLabel,
  }: {
    children?: ReactNode | ((state: { pressed: boolean }) => ReactNode);
    testID?: string;
    onPress: () => void;
    accessibilityRole?: string;
    accessibilityState?: { checked?: boolean };
    accessibilityLabel?: string;
  }) => (
    <button
      data-testid={testID}
      onClick={onPress}
      role={accessibilityRole}
      aria-checked={accessibilityState?.checked}
      aria-label={accessibilityLabel}
    >
      {typeof children === 'function' ? children({ pressed: false }) : children}
    </button>
  ),
  StyleSheet: { hairlineWidth: 1 },
  TextInput: ({
    value,
    onChangeText,
    testID,
    accessibilityLabel,
  }: {
    value: string;
    onChangeText: (v: string) => void;
    accessibilityLabel: string;
    testID: string;
  }) => (
    <input
      aria-label={accessibilityLabel}
      data-testid={testID}
      value={value}
      onChange={({ currentTarget }) => {
        if ('value' in currentTarget && typeof currentTarget.value === 'string') onChangeText(currentTarget.value);
      }}
    />
  ),
}));
vi.mock('@/hooks/useAppTheme', () => ({ useAppTheme: () => ({ tokens: {} }), spacing: {} }));
vi.mock('@/components/presentation/foundation/action-button', () => ({
  ActionButton: ({
    label,
    onPress,
    disabled,
    testID,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    testID?: string;
  }) => (
    <button data-testid={testID} disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
vi.mock('@/hooks/useWorkoutQuery', () => ({ useWorkoutQuery: () => undefined }));
vi.mock('expo-localization', () => ({ getLocales: () => [{ decimalSeparator: '.' }] }));
vi.mock('@/components/presentation/foundation/chip', () => ({
  Chip: ({
    label,
    testID,
    onPress,
    selected,
  }: {
    label: string;
    testID?: string;
    onPress: () => void;
    selected: boolean;
  }) => (
    <button data-testid={testID} aria-pressed={selected} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock('@/components/presentation/foundation/haptics', () => ({ haptics: { selection: () => {} } }));
vi.mock('@/components/presentation/foundation/ms-icon-source', () => ({ MsIconSrc: () => null }));
vi.mock('./routine-exercise-card', () => ({ RoutineCardSectionLabel: () => null }));
vi.mock('./progressive-overload', () => ({ ProgressionRulesEditor: () => null }));
vi.mock('@tolgee/react', () => ({
  useTranslate: () => ({ t: (k: string, args?: { weight?: string }) => (args?.weight ? k + ' ' + args.weight : k) }),
}));
afterEach(cleanup);

const kg = (weight: number) => new Weight(weight, 'kilograms');
const step = new BigNumber(2.5);
const bench = makeWeightedBlueprint({ progression: [] });
const formatStep = (weight: BigNumber) => weight.toString() + ' kg';

function open({
  initial = bench,
  suggestedWeight,
  routine = false,
}: {
  initial?: WeightedExerciseBlueprint;
  suggestedWeight?: Weight;
  routine?: boolean;
} = {}) {
  const change = vi.fn<(config: WeightedExerciseBlueprint['adaptiveProgression']) => void>();
  const rules = vi.fn();
  function Editor() {
    const [exercise, setExercise] = useState(initial);
    const props = {
      exercise,
      unit: 'kilograms' as const,
      fallbackStep: step,
      formatStep,
      onAdaptiveChange: (adaptiveProgression: WeightedExerciseBlueprint['adaptiveProgression']) => {
        change(adaptiveProgression);
        setExercise((e) => e.with({ adaptiveProgression }));
      },
      onChange: (progression: ProgressionRule[]) => {
        rules(progression);
        setExercise((e) => e.with({ progression }));
      },
    };
    return routine ? (
      <RoutineProgressionEditor {...props} />
    ) : (
      <ProgressionSheetContent
        {...props}
        suggestedWeight={suggestedWeight}
        nextExercise={nextRecordedExercise(exercise, exercise.progressionKey(), {}, props.unit)}
        formatWeight={formatStep}
        weightKnown={false}
      />
    );
  }
  const screen = render(<Editor />);
  return {
    ...screen,
    click: (id: string) => fireEvent.click(screen.getByTestId(id)),
    enter: (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } }),
    change,
    rules,
  };
}

it('enables Adaptive in one tap without a starting load, previews it, and switches back in one tap', () => {
  const ui = open();
  ui.click('progression-adaptive');
  expect(ui.change).toHaveBeenLastCalledWith(
    expect.objectContaining({ startingWeight: undefined, increment: kg(2.5) }),
  );
  expect(ui.getByDisplayValue('')).toBe(ui.getByTestId('adaptive-start'));
  expect(ui.getByRole('radio', { checked: true })).toBe(ui.getByTestId('progression-adaptive'));
  expect(ui.getByTestId('progression-preview')).toHaveProperty('textContent', expect.stringContaining('+7.5 kg'));
  expect(ui.queryByTestId('progression-rules-toggle')).toBeNull();
  ui.click('progression-weight');
  expect(ui.change).toHaveBeenLastCalledWith(undefined);
  expect(ui.rules).toHaveBeenCalledTimes(1);
  expect(ui.getByRole('radio', { checked: true })).toBe(ui.getByTestId('progression-weight'));
  expect(ui.queryByTestId('adaptive-start')).toBeNull();
});

it('applies step and RIR chips immediately and holds typed step and load edits until Apply', () => {
  const ui = open();
  ui.click('progression-adaptive');
  ui.click('adaptive-step-5');
  ui.click('adaptive-rir-2');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ increment: kg(5), targetRir: 2 }));
  expect(ui.getByText('adaptive.rir.body')).toBeTruthy();
  ui.click('adaptive-step-custom');
  ui.enter('adaptive-step', '0');
  expect(ui.getByTestId('adaptive-step-apply')).toHaveProperty('disabled', true);
  ui.enter('adaptive-step', '3,5');
  ui.enter('adaptive-start', '6');
  ui.enter('adaptive-start', '60');
  expect(ui.change).toHaveBeenCalledTimes(3);
  ui.click('adaptive-step-apply');
  expect(ui.change).toHaveBeenLastCalledWith(
    expect.objectContaining({ increment: kg(3.5), startingWeight: undefined }),
  );
  ui.click('adaptive-start-apply');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ increment: kg(3.5), startingWeight: kg(60) }));
  expect(ui.getByTestId('progression-preview')).toHaveProperty('textContent', expect.stringContaining('63.5 kg'));
  ui.click('adaptive-rir-off');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ targetRir: undefined }));
  ui.click('adaptive-start-clear');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ startingWeight: undefined }));
});

it('prefills the suggestion when enabling and offers a one-tap suggestion after editing', () => {
  const ui = open({ suggestedWeight: kg(50) });
  ui.click('progression-adaptive');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ startingWeight: kg(50) }));
  expect(ui.queryByTestId('adaptive-start-suggestion')).toBeNull();
  ui.click('adaptive-start-clear');
  expect(ui.getByTestId('adaptive-start-suggestion')).toHaveProperty('textContent', expect.stringContaining('50 kg'));
  ui.click('adaptive-start-suggestion');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ startingWeight: kg(50) }));
});

it('accepts zero added weight for bodyweight and formats its preview', () => {
  const ui = open({ initial: bench.with({ resistance: 'bodyweight' }) });
  ui.click('progression-adaptive');
  ui.enter('adaptive-start', '0');
  ui.click('adaptive-start-apply');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ startingWeight: kg(0) }));
  expect(ui.getByTestId('progression-preview')).toHaveProperty(
    'textContent',
    expect.stringContaining('exercise.short_bodyweight.label +2.5 kg'),
  );
});

it('puts Adaptive inside the routine progression control and can switch to Off', () => {
  const ui = open({ routine: true });
  ui.click('routine-progression-adaptive');
  expect(ui.getByRole('radio', { checked: true })).toBe(ui.getByTestId('routine-progression-adaptive'));
  ui.click('adaptive-rir-0');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ targetRir: 0 }));
  ui.click('routine-progression-off');
  expect(ui.change).toHaveBeenLastCalledWith(undefined);
  expect(ui.rules).toHaveBeenCalledWith([]);
});

it('keeps Custom visible and offers a separate Adaptive choice for custom routines', () => {
  const ui = open({
    routine: true,
    initial: bench.with({ progression: [ProgressionRule.load(step, { type: 'lowestSets', pick: 'first' })] }),
  });
  expect(ui.getByRole('radio', { checked: true })).toBe(ui.getByTestId('routine-progression-custom'));
  fireEvent.click(ui.getByText('adaptive.choice.label'));
  expect(ui.getByRole('radio', { checked: true })).toBe(ui.getByTestId('routine-progression-adaptive'));
});

it('suggests a logged working load and ignores the weight in a skipped slot', () => {
  const exercise = makeWeightedBlueprint();
  const weight = new Weight(60, 'kilograms');
  const session = makeSession([exercise]);
  const routine = session.with({ blueprint: session.blueprint.with({ id: 'push' }) });
  const result = (reps: (number | undefined)[]) =>
    suggestedStartingLoad(routine.withExercise(0, makeRecordedExercise(exercise, reps, weight)), 'push', exercise);
  expect(result([undefined])).toBeUndefined();
  expect(result([8])).toEqual(weight);
});

it('explains why saving an ineligible draft switches it to manual progression', () => {
  const initial = bench.with({
    resistance: 'none',
    adaptiveProgression: createAdaptiveProgression(kg(60), kg(5)),
  });
  const ui = open({ initial });
  expect(ui.getByText('adaptive.ineligible.body')).toBeTruthy();
  expect(ui.queryByTestId('progression-adaptive')).toBeNull();
});

it('edits assisted steps, accepts zero assistance, and offers the prior counterweight', () => {
  const ui = open({ initial: bench.with({ resistance: 'assisted' }), suggestedWeight: kg(20) });
  ui.click('progression-adaptive');
  expect(ui.getByText('progression_sheet.step.assisted.label')).toBeTruthy();
  expect(ui.getByText(/adaptive.start.assisted.label/)).toBeTruthy();
  expect(ui.getByTestId('progression-preview')).toHaveProperty(
    'textContent',
    expect.stringContaining('exercise.short_bodyweight.label -20 kg'),
  );
  ui.click('adaptive-step-custom');
  expect(ui.getByLabelText('adaptive.step.assisted.label')).toBeTruthy();
  ui.enter('adaptive-start', '0');
  ui.click('adaptive-start-apply');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ startingWeight: kg(0) }));
  expect(ui.getByTestId('adaptive-start-suggestion')).toHaveProperty(
    'textContent',
    expect.stringContaining('exercise.short_bodyweight.label -20 kg'),
  );
  ui.click('adaptive-start-suggestion');
  expect(ui.change).toHaveBeenLastCalledWith(expect.objectContaining({ startingWeight: kg(20) }));
  ui.click('adaptive-start-clear');
  expect(ui.getByTestId('progression-preview')).toHaveProperty('textContent', expect.stringContaining('−7.5 kg'));
});
