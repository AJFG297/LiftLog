import AiPlanner from '@/app/(tabs)/settings/ai/planner';
import en from '@/i18n/en.json';
import { builtInBackendId } from '@/models/backend';
import { initChat } from '@/store/ai-planner';
import { backendsReducer, setBackendAssignment, setBackendsHydrated } from '@/store/backends';
import { settingsReducer } from '@/store/settings';
import { configureStore, type Middleware } from '@reduxjs/toolkit';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { Provider } from 'react-redux';
import { afterEach, expect, it, vi } from 'vitest';

const { push, onAction } = vi.hoisted(() => ({ push: vi.fn(), onAction: vi.fn() }));

vi.mock('@/services/api-consts', () => ({ apiBaseUrl: '' }));
vi.mock('@/store', async () => ({ useAppSelector: (await import('react-redux')).useSelector }));
vi.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push }) }));
vi.mock('@tolgee/react', () => ({
  useTranslate: () => ({ t: (key: keyof typeof en) => en[key] }),
}));
vi.mock('react-native', () => ({ View: ({ children }: PropsWithChildren) => <div>{children}</div> }));
vi.mock('react-native-paper', () => ({}));
vi.mock('react-native-reanimated', () => ({}));
vi.mock('react-native-keyboard-controller', () => ({}));
vi.mock('react-native-safe-area-context', () => ({}));
vi.mock('@/hooks/useAppTheme', () => ({ spacing: { 2: 8, 3: 12 } }));
vi.mock('@/hooks/useScrollListener', () => ({}));
vi.mock('@/components/presentation/ai-planner/chat-bubble', () => ({}));
vi.mock('@/components/presentation/ai-planner/share-program-button', () => ({}));
vi.mock('@/components/presentation/foundation/icon-button', () => ({}));
vi.mock('@/components/presentation/foundation/empty-info', () => ({
  default: ({ children }: PropsWithChildren) => <p>{children}</p>,
}));
vi.mock('@/components/presentation/foundation/button', () => ({
  default: ({ children, onPress }: PropsWithChildren<{ onPress: () => void }>) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPlanner(isHydrated: boolean) {
  const recordAction: Middleware = () => (next) => (action) => {
    onAction(action);
    return next(action);
  };
  const store = configureStore({
    reducer: { backends: backendsReducer, settings: settingsReducer },
    middleware: (defaults) => defaults().concat(recordAction),
  });
  store.dispatch(setBackendAssignment({ feature: 'aiPlanner', backendId: builtInBackendId }));
  store.dispatch(setBackendsHydrated(isHydrated));
  render(
    <Provider store={store}>
      <AiPlanner />
    </Provider>,
  );
}

it('offers backend settings after hydration when the assigned planner is unavailable', () => {
  renderPlanner(true);

  expect(screen.getByText('Choose a backend for the AI planner to start a chat.')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(onAction).not.toHaveBeenCalledWith(initChat());
  fireEvent.click(screen.getByRole('button', { name: 'Open Backends' }));
  expect(push).toHaveBeenCalledWith('/settings/backends');
});

it('waits for hydration before offering backend settings or starting a chat', () => {
  renderPlanner(false);

  expect(screen.queryByRole('button', { name: 'Open Backends' })).toBeNull();
  expect(onAction).not.toHaveBeenCalledWith(initChat());
});
