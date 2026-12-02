import { BackupImportGate } from '@/components/smart/backup-import-gate';
import {
  backupRestoreFinished,
  backupRestoreStarted,
  importDataFromBytes,
  receiveIncomingBackup,
  settingsReducer,
} from '@/store/settings';
import { configureStore, createListenerMiddleware, type Middleware, type UnknownAction } from '@reduxjs/toolkit';
import { render, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type AlertButton = { text: string; onPress?: () => void };
const alertMock = vi.hoisted(() => vi.fn<(title: string, body: string, buttons: AlertButton[]) => void>());

vi.mock('@/store', async () => {
  const { useSelector, useStore } = await import('react-redux');
  return { useAppSelector: useSelector, useAppStore: useStore };
});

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
  listener.startListening({
    actionCreator: importDataFromBytes,
    effect: (_, { dispatch }) => {
      dispatch(backupRestoreStarted());
    },
  });
  const recordActions: Middleware = () => (next) => (action) => {
    dispatched.push(action as UnknownAction);
    return next(action);
  };
  const store = configureStore({
    reducer: { settings: settingsReducer },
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
    const [title, body, buttons] = alertMock.mock.calls[0]!;
    expect(title).toBe('backup.incoming.confirm.title');
    expect(body).toBe('backup.incoming.confirm.body');
    expect(buttons).toHaveLength(2);
    expect(dispatched.some(importDataFromBytes.match)).toBe(false);

    // Cancelling does not restore.
    buttons[0]?.onPress?.();
    expect(dispatched.some(importDataFromBytes.match)).toBe(false);

    // A new open after cancelling can still be confirmed.
    act(() => {
      store.dispatch(receiveIncomingBackup({ bytes }));
      alertMock.mock.calls[1]?.[2][1]?.onPress?.();
    });
    const action = dispatched.find(importDataFromBytes.match);
    expect(action?.payload.bytes).toBe(bytes);
  });
  it('ignores overlapping prompts and restores and accepts another backup when the restore finishes', () => {
    const { store, dispatched } = makeStore();
    const gate = (
      <Provider store={store}>
        <BackupImportGate />
      </Provider>
    );

    const mounted = render(gate);
    const incoming = receiveIncomingBackup({ bytes: new Uint8Array([0x1f, 0x8b]) });
    act(() => {
      store.dispatch(incoming);
      store.dispatch(incoming);
    });
    expect(alertMock).toHaveBeenCalledOnce();

    act(() => {
      alertMock.mock.calls[0]?.[2][1]?.onPress?.();
      alertMock.mock.calls[0]?.[2][1]?.onPress?.();
      store.dispatch(incoming);
    });
    expect(alertMock).toHaveBeenCalledOnce();
    expect(dispatched.filter(importDataFromBytes.match)).toHaveLength(1);

    mounted.unmount();
    render(gate);
    act(() => {
      store.dispatch(incoming);
    });
    expect(alertMock).toHaveBeenCalledOnce();

    act(() => {
      store.dispatch(backupRestoreFinished());
      store.dispatch(incoming);
    });
    expect(alertMock).toHaveBeenCalledTimes(2);
  });
});
