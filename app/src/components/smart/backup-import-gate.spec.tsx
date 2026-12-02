import { BackupImportGate } from '@/components/smart/backup-import-gate';
import { importDataFromBytes, receiveIncomingBackup } from '@/store/settings';
import { configureStore, createListenerMiddleware, type Middleware, type UnknownAction } from '@reduxjs/toolkit';
import { render, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const alertMock = vi.hoisted(() => vi.fn());

vi.mock('react-native', () => ({
  Alert: { alert: alertMock },
}));

vi.mock('@tolgee/react', () => ({
  useTranslate: () => ({ t: (key: string) => key }),
}));

vi.mock('@/hooks/useAppTheme', () => ({
  useAppTheme: () => ({ colors: { error: '#d00' } }),
}));

vi.mock('@/components/presentation/foundation/confirmation-dialog', () => ({
  default: () => null,
}));

vi.mock('@/components/presentation/foundation/limited-html', () => ({
  default: () => null,
}));

function makeStore() {
  const dispatched: UnknownAction[] = [];
  const listener = createListenerMiddleware();
  const recordActions: Middleware = () => (next) => (action) => {
    dispatched.push(action as UnknownAction);
    return next(action);
  };
  const store = configureStore({
    reducer: (state: Record<string, never> = {}) => state,
    middleware: (getDefault) =>
      getDefault({ serializableCheck: false }).prepend(listener.middleware).concat(recordActions),
  });
  return { store, dispatched };
}

describe('BackupImportGate', () => {
  beforeEach(() => {
    alertMock.mockReset();
  });

  it('asks confirmation before restoring an incoming backup and dispatches importDataFromBytes on confirm', () => {
    const { store, dispatched } = makeStore();
    render(
      <Provider store={store}>
        <BackupImportGate />
      </Provider>,
    );

    const bytes = new Uint8Array([0x1f, 0x8b, 0x08]);
    act(() => {
      store.dispatch(receiveIncomingBackup({ bytes }));
    });

    expect(alertMock).toHaveBeenCalledOnce();
    const [title, body, buttons] = alertMock.mock.calls[0] as [
      string,
      string,
      Array<{ text: string; onPress?: () => void }>,
    ];
    expect(title).toBe('backup.incoming.confirm.title');
    expect(body).toBe('backup.incoming.confirm.body');
    expect(buttons).toHaveLength(2);
    expect(dispatched.some(importDataFromBytes.match)).toBe(false);

    // Cancelling does not restore.
    buttons[0]?.onPress?.();
    expect(dispatched.some(importDataFromBytes.match)).toBe(false);

    // Confirming triggers backup import with the received bytes.
    act(() => {
      buttons[1]?.onPress?.();
    });
    const action = dispatched.find(importDataFromBytes.match);
    expect(action?.payload.bytes).toBe(bytes);
  });
});
