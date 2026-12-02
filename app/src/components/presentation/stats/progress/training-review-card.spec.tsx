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
vi.mock('@tolgee/react', () => ({
  useTranslate: () => ({
    t: (key: string, args?: { count?: number }) =>
      key === 'progress.review.show_misses.button' ? 'Review volume (' + args?.count + ')' : key,
  }),
}));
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
  target: { min: 8, max: 12 },
};
function open() {
  const screen = render(
    <TrainingReviewSection liftCount={1} missCount={1}>
      <TrainingReviewCard lift={lift} muscle={undefined} muscleLabel={String} />
    </TrainingReviewSection>,
  );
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

it('expands for actionable misses, shows their count when collapsed, and reopens', () => {
  const screen = open();
  expect(screen.getByText('progress.review.more_recovery.button')).toBeTruthy();
  fireEvent.click(screen.getByText('progress.review.hide.button'));
  expect(screen.queryByText('progress.review.more_recovery.button')).toBeNull();
  fireEvent.click(screen.getByText('Review volume (1)'));
  expect(screen.getByText('progress.review.more_recovery.button')).toBeTruthy();
});

it('starts collapsed for gain and hold and opens when the asynchronous review reports a miss', () => {
  const view = (missCount: number) => (
    <TrainingReviewSection liftCount={2} missCount={missCount}>
      Reviewed lifts
    </TrainingReviewSection>
  );
  const screen = render(view(0));
  expect(screen.getByText('progress.review.show.button')).toBeTruthy();
  expect(screen.queryByText('Reviewed lifts')).toBeNull();
  screen.rerender(view(1));
  expect(screen.getByText('Reviewed lifts')).toBeTruthy();
  fireEvent.click(screen.getByText('progress.review.hide.button'));
  screen.rerender(view(0));
  screen.rerender(view(2));
  expect(screen.queryByText('Reviewed lifts')).toBeNull();
  expect(screen.getByText('Review volume (2)')).toBeTruthy();
});
