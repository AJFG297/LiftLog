import { PlanImportPreview } from '@/components/smart/plan-import-preview';
import { ReceiveShare } from '@/app/share';
import type { PageActionsProps } from '@/components/presentation/foundation/page-actions/page-actions-props';
import type { ToastContent } from '@/components/presentation/foundation/toast';
import { PlanImportGate } from '@/components/smart/plan-import-gate';
import { ProgramBlueprint, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { stubDescriptor } from '@/models/exercise-resolver';
import { rootStateWith } from '@/models/home/__test__/root-state';
import type { NavigatorState } from '@/models/home/resume-workout';
import { encodeShareLink } from '@/models/routine-share';
import { importShareText, setActivePlan, setPendingImport, setSavedPlans } from '@/store/program';
import { applyProgramEffects } from '@/store/program/effects';
import { applyProgramImportExportEffects } from '@/store/program/import-export-effects';
import { setIsHydrated, upsertExercises } from '@/store/stored-sessions';
import { createEffectStore } from '@/utils/__test__/effect-store';
import { LocalDate } from '@js-joda/core';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { StrictMode, type PropsWithChildren, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ui = vi.hoisted(() => ({
  toast: vi.fn<(content: ToastContent) => void>(),
  goToRoutines: vi.fn(),
  navigationDispatch: vi.fn(),
  rootNavigation: { getRootState: vi.fn<() => NavigatorState>(), dispatch: vi.fn() },
  confirmTwice: false,
  capturedPrimaryPress: undefined as (() => void) | undefined,
  pathname: '/share',
  params: {} as { d?: string | string[] },
  router: { back: vi.fn(), canGoBack: vi.fn(), replace: vi.fn(), navigate: vi.fn() },
}));

vi.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useNavigation: () => ({
    dispatch: ui.navigationDispatch,
    getState: () => ({ routes: [{ name: 'index' }, { name: 'import-plan-info' }, { name: 'import-plan' }] }),
  }),
  useRouter: () => ui.router,
  useNavigationContainerRef: () => ui.rootNavigation,
  useIsFocused: () => ui.pathname === '/share',
  usePathname: () => ui.pathname,
  useLocalSearchParams: () => ui.params,
}));
vi.mock('@/hooks/useIncomingPlanFile', () => ({ useIncomingPlanFile: () => {} }));
vi.mock('@/hooks/useGoToRoutines', () => ({ useGoToRoutines: () => ui.goToRoutines }));
vi.mock('@/hooks/usePreferredWeightUnit', () => ({ usePreferredWeightUnit: () => 'kilograms' }));
vi.mock('@/hooks/useAppTheme', () => ({ spacing: { 3: 12, pageHorizontalMargin: 20 } }));
vi.mock('@/store', async () => {
  const { useSelector } = await import('react-redux');
  return {
    useAppSelector: <S, R>(selector: (state: S) => R) =>
      useSelector((state: S) => selector({ aiPlanner: {}, ...state })),
  };
});
vi.mock('react-native', () => ({ View: ({ children }: PropsWithChildren) => <div>{children}</div> }));
vi.mock('@tolgee/react', () => ({
  useTranslate: () => ({
    t: (key: string, values?: Record<string, string>) => [key, ...Object.values(values ?? {})].join(' '),
  }),
}));
vi.mock('@/components/layout/full-height-scroll-view', () => ({
  default: ({ children, floatingChildren }: PropsWithChildren<{ floatingChildren: ReactNode }>) => (
    <main>
      {children}
      {floatingChildren}
    </main>
  ),
}));
vi.mock('@/components/presentation/foundation/toast', () => ({ useToast: () => ({ show: ui.toast }) }));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
vi.mock('@/components/presentation/summary/session-summary', () => ({ default: () => null }));
vi.mock('@/components/presentation/summary/session-summary-title', () => ({ default: () => null }));
vi.mock('@/components/presentation/foundation/menu', () => ({
  default: ({ items }: { items: { key: string; label: string; onPress: () => void }[] }) =>
    items.map(({ key, label, onPress }) => (
      <button key={key} onClick={onPress}>
        {label}
      </button>
    )),
}));
vi.mock('@/components/presentation/foundation/action-button', () => ({ ActionButton: () => null }));
vi.mock('@/components/presentation/foundation/page-actions', () => ({
  PageActions: ({ primary, secondary = [] }: PageActionsProps) => {
    ui.capturedPrimaryPress = primary.onPress;
    return [primary, ...secondary].map(({ label, onPress }) => (
      <button
        key={label}
        onClick={() => {
          onPress();
          if (ui.confirmTwice) {
            onPress();
          }
        }}
      >
        {label}
      </button>
    ));
  },
}));

const lift = WeightedExerciseBlueprint.of({ name: 'Lunges', exerciseId: 'sender-lunge' });
const routine = new SessionBlueprint('Leg day', [lift], '', undefined, 'sender-routine');
const { token } = encodeShareLink({ kind: 'routine', routine });
const date = LocalDate.of(2026, 1, 1);

function setup() {
  const app = createEffectStore({});
  applyProgramEffects(app.addEffect);
  applyProgramImportExportEffects(app.addEffect);
  app.store.dispatch(upsertExercises({ 'my-lunge': stubDescriptor('Lunge') }));
  app.store.dispatch(setIsHydrated(true));
  return app;
}

afterEach(() => {
  cleanup();
  ui.confirmTwice = false;
  ui.capturedPrimaryPress = undefined;
  vi.clearAllMocks();
});

describe('routine import preview', () => {
  it('defaults to the active program, links by name and undoes only the new routine', async () => {
    const { store, settle } = setup();
    const existing = new SessionBlueprint(
      'Leg day',
      [WeightedExerciseBlueprint.of({ name: 'Lunges', exerciseId: 'my-lunge' })],
      '',
      undefined,
      'original',
    );
    store.dispatch(
      setSavedPlans({
        active: new ProgramBlueprint('Active', [existing], date),
        other: new ProgramBlueprint('Other', [], date),
      }),
    );
    store.dispatch(setActivePlan({ activePlanId: 'active' }));
    store.dispatch(importShareText({ text: token }));
    const view = render(
      <Provider store={store}>
        <PlanImportPreview addIcon={1} />
      </Provider>,
    );
    fireEvent.click(view.getByText('plan.share.import.add_to.button Active'));
    await settle();

    const sessions = store.getState().program.savedPrograms.active?.sessions;
    expect(sessions).toHaveLength(2);
    expect(sessions?.[1]?.id).toBeDefined();
    expect(sessions?.[1]?.id).not.toBe('sender-routine');
    expect(sessions?.[1]?.exercises[0]?.exerciseId).toBe('my-lunge');
    expect(ui.navigationDispatch).toHaveBeenCalledWith({ type: 'POP', payload: { count: 2 } });
    expect(ui.goToRoutines).toHaveBeenCalledWith('active');

    act(() => ui.toast.mock.calls[0]?.[0].action?.onPress());
    expect(store.getState().program.savedPrograms.active?.sessions.map((session) => session.id)).toEqual(['original']);
  });

  it.each(['routine', 'program'] as const)(
    'confirms a %s only once while the preview is still mounted',
    async (kind) => {
      const { store, settle } = setup();
      store.dispatch(setSavedPlans({ active: new ProgramBlueprint('Active', [], date) }));
      store.dispatch(setActivePlan({ activePlanId: 'active' }));
      store.dispatch(
        setPendingImport(
          kind === 'routine'
            ? { kind, sessionBlueprint: routine }
            : { kind, programBlueprint: new ProgramBlueprint('Imported', [routine], date) },
        ),
      );
      const view = render(
        <Provider store={store}>
          <PlanImportPreview addIcon={1} />
        </Provider>,
      );
      const label = kind === 'routine' ? 'plan.share.import.add_to.button Active' : 'plan.import.save.button';
      ui.confirmTwice = true;
      fireEvent.click(view.getByText(label));

      expect(store.getState().program.pendingImport).toBeUndefined();
      expect(view.queryByText(label)).toBeNull();
      await settle();
      const programs = Object.values(store.getState().program.savedPrograms);
      expect(programs).toHaveLength(kind === 'routine' ? 1 : 2);
      expect(programs.flatMap((program) => program.sessions).map((session) => session.name)).toEqual([routine.name]);
      expect(ui.goToRoutines).toHaveBeenCalledOnce();
    },
  );

  it('ignores a stale confirm callback after unmount and a replacement import', async () => {
    const { store, settle } = setup();
    const replacement = new SessionBlueprint('Upper day', [lift], '', undefined, 'replacement-routine');
    store.dispatch(setSavedPlans({ active: new ProgramBlueprint('Active', [], date) }));
    store.dispatch(setActivePlan({ activePlanId: 'active' }));
    store.dispatch(setPendingImport({ kind: 'routine', sessionBlueprint: routine.with({ id: '' }) }));

    const view = render(
      <Provider store={store}>
        <PlanImportPreview addIcon={1} />
      </Provider>,
    );
    const staleConfirm = ui.capturedPrimaryPress;
    expect(staleConfirm).toBeDefined();

    view.unmount();
    const replacementImport = { kind: 'routine' as const, sessionBlueprint: replacement };
    store.dispatch(setPendingImport(replacementImport));

    staleConfirm?.();
    await settle();

    expect(store.getState().program.savedPrograms.active?.sessions).toHaveLength(0);
    expect(store.getState().program.pendingImport).toBe(replacementImport);
  });

  it.each([
    ['Other', 'other'],
    ['plan.share.import.save_new.button', undefined],
  ])('allows choosing %s as the destination', async (name, expectedId) => {
    const { store, settle } = setup();
    store.dispatch(
      setSavedPlans({
        active: new ProgramBlueprint('Active', [], date),
        other: new ProgramBlueprint('Other', [], date),
      }),
    );
    store.dispatch(setActivePlan({ activePlanId: 'active' }));
    store.dispatch(setPendingImport({ kind: 'routine', sessionBlueprint: routine.with({ id: '' }) }));
    const view = render(
      <Provider store={store}>
        <PlanImportPreview addIcon={1} />
      </Provider>,
    );
    fireEvent.click(view.getAllByText(name)[0]!);
    fireEvent.click(
      view.getByText(expectedId ? 'plan.share.import.add_to.button Other' : name, { selector: 'main > button' }),
    );
    await settle();

    const programs = store.getState().program.savedPrograms;
    const destination = expectedId
      ? programs[expectedId]
      : Object.values(programs).find(({ name }) => name === routine.name);
    expect(destination?.sessions[0]?.name).toBe(routine.name);
    expect(programs.active?.sessions).toHaveLength(0);
  });

  it('offers the existing program-save action and a one-tap append for a one-routine file', async () => {
    const { store, settle } = setup();
    store.dispatch(setSavedPlans({ active: new ProgramBlueprint('Active', [], date) }));
    store.dispatch(setActivePlan({ activePlanId: 'active' }));
    store.dispatch(
      setPendingImport({ kind: 'program', programBlueprint: new ProgramBlueprint('Imported', [routine], date) }),
    );
    const view = render(
      <Provider store={store}>
        <PlanImportPreview addIcon={1} />
      </Provider>,
    );
    expect(view.getByText('plan.import.save.button')).toBeTruthy();
    fireEvent.click(view.getByText('plan.share.import.add_to.button Active'));
    await settle();
    const programs = store.getState().program.savedPrograms;
    expect(Object.keys(programs)).toEqual(['active']);
    expect(programs.active?.sessions[0]?.name).toBe(routine.name);
  });
});

describe('share deep-link handoff', () => {
  it.each([
    { canGoBack: true, valid: true },
    { canGoBack: false, valid: true },
    { canGoBack: true, valid: false },
    { canGoBack: false, valid: false },
  ])('leaves /share before routing a link (canGoBack: $canGoBack, valid: $valid)', ({ canGoBack, valid }) => {
    const { store } = setup();
    ui.pathname = '/share';
    ui.params = { d: valid ? token : 'invalid' };
    ui.router.canGoBack.mockReturnValue(canGoBack);
    const tree = (receiving: boolean) => (
      <StrictMode>
        <Provider store={store}>
          <PlanImportGate />
          {receiving && <ReceiveShare />}
        </Provider>
      </StrictMode>
    );
    const view = render(tree(true));
    expect(store.getState().program.pendingImport?.kind).toBe(valid ? 'routine' : undefined);
    expect(ui.rootNavigation.dispatch).not.toHaveBeenCalled();
    if (canGoBack) {
      expect(ui.router.back).toHaveBeenCalledOnce();
    } else {
      expect(ui.router.replace).toHaveBeenCalledExactlyOnceWith('/(tabs)');
    }

    ui.pathname = canGoBack ? '/routine-exercise-editor' : '/';
    ui.rootNavigation.getRootState.mockReturnValue(
      rootStateWith({ over: canGoBack ? [{ name: 'routine-exercise-editor' }] : [] }),
    );
    view.rerender(tree(false));
    expect(ui.router.navigate).not.toHaveBeenCalled();
    if (valid) {
      expect(ui.rootNavigation.dispatch.mock.calls).toEqual([
        ...(canGoBack ? [[{ target: 'root', type: 'POP', payload: { count: 1 } }]] : []),
        [
          {
            target: 'tabs',
            type: 'JUMP_TO',
            payload: { name: 'routines', params: { screen: 'import-plan', initial: false } },
          },
        ],
      ]);
    } else {
      expect(ui.rootNavigation.dispatch).not.toHaveBeenCalled();
    }
  });
});
