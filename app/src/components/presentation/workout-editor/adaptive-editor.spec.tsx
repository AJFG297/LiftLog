import { cleanup, fireEvent, render } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import BigNumber from 'bignumber.js';
import { makeSession, makeRecordedExercise, makeWeightedBlueprint } from '@/models/session-models/__test__/helpers';
import { Weight } from '@/models/weight';
import { AdaptiveEditor, suggestedStartingLoad } from './adaptive-editor';

vi.mock('react-native', () => ({
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  TextInput: ({
    value,
    onChangeText,
    testID,
  }: {
    value: string;
    onChangeText: (v: string) => void;
    testID: string;
  }) => (
    <input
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
  ActionButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) => (
    <button disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
vi.mock('@/hooks/useWorkoutQuery', () => ({ useWorkoutQuery: () => new Weight(50, 'kilograms') }));
vi.mock('@tolgee/react', () => ({ useTranslate: () => ({ t: (k: string) => k }) }));
afterEach(cleanup);

it('offers a correctable suggested load, discards unconfirmed edits and validates both loads and optional effort', () => {
  const change = vi.fn();
  const ui = render(
    <AdaptiveEditor
      exercise={makeWeightedBlueprint()}
      unit="kilograms"
      fallbackStep={new BigNumber(2.5)}
      onAdaptiveChange={change}
    />,
  );
  const click = (key: string) => fireEvent.click(ui.getByText(key));
  const enter = (id: string, value: string) => fireEvent.change(ui.getByTestId(id), { target: { value } });
  click('adaptive.enable.button');
  expect(ui.getByDisplayValue('50')).toBe(ui.getByTestId('adaptive-start'));
  enter('adaptive-start', '60');
  click('generic.cancel.button');
  expect(change).not.toHaveBeenCalled();
  click('adaptive.enable.button');
  for (const field of ['adaptive-step', 'adaptive-start']) {
    for (const invalid of ['10000', '0.001', '5.125']) {
      enter(field, invalid);
      click('adaptive.apply.button');
      expect(change).not.toHaveBeenCalled();
    }
    enter(field, '60');
  }
  enter('adaptive-step', '0');
  click('adaptive.apply.button');
  enter('adaptive-step', '2,5');
  enter('adaptive-rir', '5');
  click('adaptive.apply.button');
  expect(change).not.toHaveBeenCalled();
  enter('adaptive-rir', '2');
  enter('adaptive-start', '60');
  click('adaptive.apply.button');
  expect(change).toHaveBeenCalledWith(
    expect.objectContaining({
      startingWeight: new Weight(60, 'kilograms'),
      increment: new Weight(2.5, 'kilograms'),
      targetRir: 2,
    }),
  );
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
  const exercise = makeWeightedBlueprint().with({
    resistance: 'bodyweight',
    adaptiveProgression: {
      slotId: 's',
      baselineId: 'b',
      startingWeight: new Weight(60, 'kilograms'),
      increment: new Weight(5, 'kilograms'),
    },
  });
  const ui = render(
    <AdaptiveEditor exercise={exercise} unit="kilograms" fallbackStep={new BigNumber(5)} onAdaptiveChange={vi.fn()} />,
  );
  expect(ui.getByText('adaptive.ineligible.body')).toBeTruthy();
  expect(ui.queryByText('adaptive.edit.button')).toBeNull();
});
