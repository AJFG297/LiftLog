import { BackendPicker } from '@/components/smart/backend-picker';
import type { SelectPickerProps } from '@/components/presentation/foundation/select-picker';
import { Backend, builtInBackendId } from '@/models/backend';
import { backendsReducer, putBackend, setBackendAssignment } from '@/store/backends';
import { configureStore } from '@reduxjs/toolkit';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/api-consts', () => ({ apiBaseUrl: '' }));
vi.mock('@/store', async () => {
  const { useSelector } = await import('react-redux');
  return {
    useAppSelectorWithArg: <State, Arg, Result>(selector: (state: State, arg: Arg) => Result, arg: Arg) =>
      useSelector((state: State) => selector(state, arg)),
  };
});
vi.mock('@tolgee/react', () => ({ useTranslate: () => ({ t: () => 'None' }) }));
vi.mock('@/components/presentation/foundation/select-picker', () => ({
  default: ({ value, options, onChange, enabled }: SelectPickerProps<string>) => (
    <select
      aria-label="Backend"
      value={value}
      disabled={!enabled}
      onChange={({ currentTarget }) => {
        if ('value' in currentTarget && typeof currentTarget.value === 'string') {
          onChange(currentTarget.value);
        }
      }}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

afterEach(cleanup);

function renderPicker(server?: Backend) {
  const store = configureStore({ reducer: { backends: backendsReducer } });
  store.dispatch(setBackendAssignment({ feature: 'aiPlanner', backendId: builtInBackendId }));
  if (server) {
    store.dispatch(putBackend(server));
  }
  render(
    <Provider store={store}>
      <BackendPicker feature="aiPlanner" />
    </Provider>,
  );
  return store;
}

describe('BackendPicker', () => {
  it('shows None and disables the picker when there are no servers', () => {
    renderPicker();

    expect(screen.getByDisplayValue('None')).toHaveProperty('disabled', true);
  });

  it('shows None for an unavailable assignment and lets the user choose a server', () => {
    const store = renderPicker({
      id: 'home',
      name: 'Home server',
      url: 'https://forza.example.com',
      kind: 'liftlog',
      headers: [],
    });
    const picker = screen.getByDisplayValue('None');
    expect(picker).toHaveProperty('disabled', false);

    fireEvent.change(picker, { target: { value: 'home' } });

    expect(screen.getByDisplayValue('Home server')).toBe(picker);
    expect(store.getState().backends.assignments.aiPlanner).toBe('home');
  });
});
