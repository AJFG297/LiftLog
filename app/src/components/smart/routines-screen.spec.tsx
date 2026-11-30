import { RoutinesScreen } from '@/components/smart/routines-screen';
import { ProgramBlueprint, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { RemoteData } from '@/models/remote';
import { Session } from '@/models/session-models';
import programReducer, { setActivePlan, setSavedPlans, setUpcomingSessions } from '@/store/program';
import { settingsReducer } from '@/store/settings';
import { storedSessionsReducer } from '@/store/stored-sessions';
import { LocalDate } from '@js-joda/core';
import { configureStore } from '@reduxjs/toolkit';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { Provider } from 'react-redux';
import { afterEach, expect, it, vi } from 'vitest';

const ui = vi.hoisted(() => ({
  start: vi.fn<(session: Session) => void>(),
  hydrate: vi.fn<(routine: SessionBlueprint) => Session>(),
}));

vi.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useFocusEffect: () => {},
  useRouter: () => ({ canGoBack: () => false }),
}));
vi.mock('@tolgee/react', () => ({
  useTranslate: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params
        ? `${key}:${Object.entries(params)
            .map(([k, v]) => `${k}=${String(v)}`)
            .join(',')}`
        : key,
  }),
}));
vi.mock('react-native', () => ({
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Pressable: ({ children, testID, onPress }: PropsWithChildren<{ testID?: string; onPress?: () => void }>) => (
    <button data-testid={testID} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock('react-native-gesture-handler', () => ({
  ScrollView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('@/store', async () => ({ useAppSelector: (await import('react-redux')).useSelector }));
vi.mock('@/hooks/useAppTheme', () => ({
  useAppTheme: () => ({ tokens: {} }),
  spacing: { 2: 8, 3: 12, 5: 20 },
}));
vi.mock('@/hooks/useFormatDate', () => ({ useFormatDate: () => () => '' }));
vi.mock('@/hooks/useStartWorkoutWithConfirmation', () => ({
  useStartWorkoutWithConfirmation: () => ({ start: ui.start }),
}));
vi.mock('@/hooks/useWorkoutQuery', () => ({ useWorkoutQuery: () => undefined, listDep: (value: unknown) => value }));
vi.mock('@/components/smart/services-provider', () => ({
  useServices: () => ({ sessionService: { hydrateSessionFromBlueprint: ui.hydrate } }),
}));
vi.mock('@/components/smart/program-list-item', () => ({ ProgramListItem: () => null, programSummary: () => '' }));
vi.mock('@/components/presentation/foundation/ms-icon-source', () => ({ MsIconSrc: () => null }));
vi.mock('@/components/presentation/foundation/select-picker', () => ({ default: () => null }));
vi.mock('@/components/presentation/workout-editor/routine-color-swatches', () => ({ RoutineColorDot: () => null }));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));

afterEach(cleanup);

it('starts the tapped copy of an identical routine with its own ID', () => {
  const first = new SessionBlueprint(
    'Leg day',
    [WeightedExerciseBlueprint.of({ name: 'Squat' })],
    '',
    undefined,
    'first',
  );
  const second = first.with({ id: 'second' });
  const next = Session.getEmptySession(first, 'kilograms');
  ui.hydrate.mockImplementation((routine) => Session.getEmptySession(routine, 'kilograms'));
  const store = configureStore({
    reducer: { program: programReducer, settings: settingsReducer, storedSessions: storedSessionsReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(setSavedPlans({ active: new ProgramBlueprint('Active', [first, second], LocalDate.now()) }));
  store.dispatch(setActivePlan({ activePlanId: 'active' }));
  store.dispatch(setUpcomingSessions(RemoteData.success([next])));

  const view = render(
    <Provider store={store}>
      <RoutinesScreen />
    </Provider>,
  );
  const [startFirst, startSecond] = view.getAllByTestId('routine-start');
  fireEvent.click(startFirst!);
  fireEvent.click(startSecond!);

  expect(ui.start).toHaveBeenNthCalledWith(1, next);
  expect(ui.hydrate).toHaveBeenCalledOnce();
  expect(ui.hydrate.mock.calls[0]?.[0].id).toBe('second');
  expect(ui.start.mock.calls.map(([session]) => session.blueprint.id)).toEqual(['first', 'second']);
});

it('shows Day 2 of 2 when the second copy of an identical routine is next', () => {
  const first = new SessionBlueprint(
    'Leg day',
    [WeightedExerciseBlueprint.of({ name: 'Squat' })],
    '',
    undefined,
    'first',
  );
  const second = first.with({ id: 'second' });
  const next = Session.getEmptySession(second, 'kilograms');
  const store = configureStore({
    reducer: { program: programReducer, settings: settingsReducer, storedSessions: storedSessionsReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(setSavedPlans({ active: new ProgramBlueprint('Active', [first, second], LocalDate.now()) }));
  store.dispatch(setActivePlan({ activePlanId: 'active' }));
  store.dispatch(setUpcomingSessions(RemoteData.success([next])));

  const view = render(
    <Provider store={store}>
      <RoutinesScreen />
    </Provider>,
  );

  expect(view.getByText('routines.active_program.day.label:day=2,count=2')).toBeTruthy();
});
