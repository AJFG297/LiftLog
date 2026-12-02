import { useIncomingPlanFile } from '@/hooks/useIncomingPlanFile';
import { importPlanFromUri } from '@/store/program';
import { configureStore, type Middleware } from '@reduxjs/toolkit';
import { act, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { Provider } from 'react-redux';
import { expect, it, vi } from 'vitest';

const linking = vi.hoisted(() => ({
  getInitialURL: vi.fn<() => Promise<string | null>>(),
  addEventListener: vi.fn<(event: string, handler: (event: { url: string }) => void) => { remove: () => void }>(),
}));
vi.mock('expo-linking', () => linking);

it('handles launch files once across remounts and still accepts later file opens', async () => {
  const dispatched: string[] = [];
  const capture: Middleware = () => (next) => (action) => {
    if (importPlanFromUri.match(action)) dispatched.push(action.payload.uri);
    return next(action);
  };
  const store = configureStore({
    reducer: (state: Record<string, never> = {}) => state,
    middleware: (getDefault) => getDefault().concat(capture),
  });
  const wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;
  const remove = vi.fn();
  linking.addEventListener.mockReturnValue({ remove });

  const handoff = 'content://provider/handoff.sqlite.gz';
  const launch = 'file:///launch.sqlite.gz';
  const lookup = Promise.withResolvers<string>();
  linking.getInitialURL.mockReturnValue(lookup.promise);
  const first = renderHook(useIncomingPlanFile, { wrapper });
  act(() => linking.addEventListener.mock.calls.at(-1)?.[1]({ url: handoff }));
  first.unmount();

  const second = renderHook(useIncomingPlanFile, { wrapper });
  await act(async () => lookup.resolve(handoff));
  expect(dispatched).toEqual([handoff]);
  second.unmount();

  linking.getInitialURL.mockResolvedValue(launch);
  const third = renderHook(useIncomingPlanFile, { wrapper });
  await act(async () => {});
  expect(dispatched).toEqual([handoff, launch]);
  third.unmount();

  const fourth = renderHook(useIncomingPlanFile, { wrapper });
  await act(async () => {});
  expect(dispatched).toEqual([handoff, launch]);
  expect(remove).toHaveBeenCalledTimes(3);

  act(() => linking.addEventListener.mock.calls.at(-1)?.[1]({ url: launch }));
  expect(dispatched).toEqual([handoff, launch, launch]);

  const later = 'content://provider/later.sqlite.gz';
  act(() => linking.addEventListener.mock.calls.at(-1)?.[1]({ url: later }));
  fourth.unmount();
  linking.getInitialURL.mockResolvedValue(later);
  renderHook(useIncomingPlanFile, { wrapper });
  await act(async () => {});
  expect(dispatched).toEqual([handoff, launch, launch, later]);
});
