import { cleanup, fireEvent, render } from '@testing-library/react';
import { LocalDate } from '@js-joda/core';
import type { PropsWithChildren } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { Weight } from '@/models/weight';
import type { ReviewedLift } from '@/store/stats/training-review';
import { TrainingReviewCard, TrainingReviewSection } from './training-review-card';

const state = vi.hoisted(() => ({ draft: false, push: vi.fn() }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: state.push }) }));
vi.mock('@/store', () => ({ useAppSelector: () => 'program' }));
vi.mock('@/components/smart/routine-draft', () => ({ useRoutineDraft: () => state.draft }));
vi.mock('@tolgee/react', () => ({ useTranslate: () => ({ t: (key: string) => key }) }));
vi.mock('react-native', () => ({ View: ({ children }: PropsWithChildren) => <div>{children}</div> }));
vi.mock('@/hooks/useAppTheme', () => ({ spacing: {}, useAppTheme: () => ({ tokens: {} }) }));
vi.mock('@/hooks/useFormatDate', () => ({ useFormatDate: () => String }));
vi.mock('@/hooks/usePreferredWeightUnit', () => ({
  usePreferredWeightFormat: () => ({ unit: 'kilograms', formatWeight: String }),
}));
vi.mock('@/components/presentation/foundation/card', () => ({
  Card: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
function Button({ label, onPress }: { label: string; onPress: () => void }) {
  return <button onClick={onPress}>{label}</button>;
}
vi.mock('@/components/presentation/foundation/action-button', () => ({ ActionButton: Button }));
vi.mock('@/components/presentation/foundation/chip', () => ({ Chip: Button }));
vi.mock('./progress-section', () => ({
  ProgressSection: ({ children, action }: PropsWithChildren<{ action?: Parameters<typeof Button>[0] }>) => (
    <section>
      {action && <Button {...action} />}
      {children}
    </section>
  ),
}));
vi.mock('@/components/presentation/stats/amount-format', () => ({ formatHalves: String }));

const load = new Weight(60, 'kilograms');
const baseline = {
  slotId: 'slot',
  baselineId: 'baseline',
  startingWeight: load,
  increment: new Weight(2.5, 'kilograms'),
};
const lift: ReviewedLift = {
  kind: 'miss',
  edit: { routineId: 'routine', slotId: 'slot', baselineId: 'baseline', fromSets: 3, load },
  exercise: WeightedExerciseBlueprint.of({ name: 'Bench', adaptiveProgression: baseline }),
  sessionIndex: 1,
  routineName: 'Press',
  before: [10, 8, 7],
  after: [10, 9, 6],
  beforeDate: LocalDate.parse('2026-03-01'),
  afterDate: LocalDate.parse('2026-03-04'),
  load,
  target: { min: 8, max: 12 },
};
function open() {
  const screen = render(
    <TrainingReviewSection hasEvidence>
      <TrainingReviewCard lift={lift} muscle={undefined} muscleLabel={String} />
    </TrainingReviewSection>,
  );
  fireEvent.click(screen.getByText('progress.review.show.button'));
  return screen;
}
afterEach(() => {
  cleanup();
  state.push.mockReset();
  state.draft = false;
});
it('offers a scoped preview only after the lifter reports needing more rest', () => {
  const screen = open();
  expect(screen.getByText(/10 \/ 9 \/ 6/)).toBeTruthy();
  expect(screen.queryByText('progress.review.preview.button')).toBeNull();
  fireEvent.click(screen.getByText('progress.review.recovered.button'));
  expect(screen.getByText('progress.review.keep.body')).toBeTruthy();
  expect(screen.queryByText('progress.review.preview.button')).toBeNull();
  fireEvent.click(screen.getByText('progress.review.more_recovery.button'));
  fireEvent.click(screen.getByText('progress.review.preview.button'));
  expect(state.push).toHaveBeenCalledWith({
    pathname: '/routines/manage-workouts/program/manage-session/1',
    params: { ...lift.edit, fromSets: '3', load: '60', unit: 'kilograms' },
  });
});
it('reopens the existing draft without inserting another edit', () => {
  state.draft = true;
  const screen = open();
  fireEvent.click(screen.getByText('progress.review.more_recovery.button'));
  fireEvent.click(screen.getByText('progress.review.open_draft.button'));
  expect(state.push).toHaveBeenCalledWith('/routines/manage-workouts/program/manage-session/1');
});
