import { cleanup, fireEvent, render } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { HistoryRangeCard, RangeDay } from './history-range-card';

vi.mock('react-native', () => ({
  View: ({ children, accessibilityLabel }: PropsWithChildren<{ accessibilityLabel?: string }>) => (
    <div aria-label={accessibilityLabel}>{children}</div>
  ),
  Pressable: ({
    children,
    onPress,
    accessibilityLabel,
  }: PropsWithChildren<{ onPress: () => void; accessibilityLabel: string }>) => (
    <button aria-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock('@/hooks/useAppTheme', () => ({ spacing: {}, useAppTheme: () => ({ tokens: {} }) }));
vi.mock('@/components/presentation/foundation/card', () => ({
  Card: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));

afterEach(cleanup);

const stats = [
  { label: 'Workouts', value: '1' },
  { label: 'Volume', value: '1.0' },
  { label: 'Time', value: '1h' },
] as const;

function day(key: string, onPress?: () => void): RangeDay {
  return {
    key,
    dayOfMonth: 1,
    color: onPress ? '#336699' : undefined,
    isToday: false,
    accessibilityLabel: key,
    onPress,
  };
}

it('opens a day with a workout from the week strip', () => {
  const onPress = vi.fn();
  const screen = render(
    <HistoryRangeCard
      stats={[...stats]}
      view={{ kind: 'week', weekdays: ['M', 'T'], days: [day('rest'), day('push', onPress)] }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'push' }));
  expect(onPress).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: 'rest' })).toBeNull();
});

it('opens a day with a workout from the 30-day calendar', () => {
  const onPress = vi.fn();
  const screen = render(
    <HistoryRangeCard
      stats={[...stats]}
      view={{ kind: 'month', weekdays: ['M'], cells: [undefined, day('rest'), day('pull', onPress)], legend: [] }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'pull' }));
  expect(onPress).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: 'rest' })).toBeNull();
});
