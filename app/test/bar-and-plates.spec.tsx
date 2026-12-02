import { configureStore } from '@reduxjs/toolkit';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { PropsWithChildren, ReactNode } from 'react';
import { Provider } from 'react-redux';
import { afterEach, expect, it, vi } from 'vitest';
import BarAndPlatesPage from '@/app/(tabs)/settings/bar-and-plates';
import english from '@/i18n/en.json';
import { configuredPlates, DEFAULT_PLATES } from '@/models/plates';
import { setUseImperialUnits, settingsReducer } from '@/store/settings';

vi.mock('@/store', async () => ({ useAppSelector: (await import('react-redux')).useSelector }));
vi.mock('expo-localization', () => ({ getLocales: () => [{ decimalSeparator: '.' }] }));
vi.mock('@tolgee/react', () => ({ useTranslate: () => ({ t: (key: keyof typeof english) => english[key] }) }));
vi.mock('@/hooks/useAppTheme', () => ({ spacing: {}, useAppTheme: () => ({ tokens: {} }) }));
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Pressable: ({ onPress, children }: { onPress: () => void; children: (state: { pressed: boolean }) => ReactNode }) => (
    <button onClick={onPress}>{children({ pressed: false })}</button>
  ),
}));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
vi.mock('@/components/layout/settings-page', () => ({ SettingsPage: ({ children }: PropsWithChildren) => children }));
vi.mock('@/components/presentation/foundation/segmented-list', () => ({
  SegmentedGroup: ({ children }: PropsWithChildren) => children,
}));
vi.mock('@/components/presentation/foundation/list-row', () => ({ ListRow: () => null }));
vi.mock('@/components/presentation/foundation/segmented-list-select', () => ({ SegmentedListSelect: () => null }));
vi.mock('@/components/presentation/foundation/segmented-list-switch', () => ({ SegmentedListSwitch: () => null }));

afterEach(cleanup);

it('accepts untouched default plates separately for each weight unit', async () => {
  const store = configureStore({ reducer: { settings: settingsReducer } });
  const plates = () => store.getState().settings.availablePlates;
  const screen = render(
    <Provider store={store}>
      <BarAndPlatesPage />
    </Provider>,
  );
  const confirm = { name: 'Use these plates for adaptive training' };
  fireEvent.click(screen.getByRole('button', confirm));
  expect(plates()).toEqual({ ...DEFAULT_PLATES, confirmedUnits: ['kilograms'] });
  expect(configuredPlates(plates(), 'pounds')).toBeUndefined();
  expect(screen.queryByRole('button', confirm)).toBeNull();

  await act(() => store.dispatch(setUseImperialUnits(true)));
  fireEvent.click(screen.getByRole('button', confirm));
  expect(plates()).toEqual({ ...DEFAULT_PLATES, confirmedUnits: ['kilograms', 'pounds'] });
  expect(screen.queryByRole('button', confirm)).toBeNull();
});
