import { StackRouter } from 'expo-router/build/react-navigation/routers';
import { describe, expect, it } from 'vitest';
import { rootStateWith } from '@/models/home/__test__/root-state';
import { goToRoutinesActions, importScreensOnTop, openImportPlanActions } from '@/models/home/go-to-routines';

const routinesScreen = {
  key: 'index-1',
  name: 'index',
  params: { focusprogramId: 'old' },
  path: '/routines?focusprogramId=old',
};
const programPage = { key: 'program-1', name: 'manage-workouts/[programId]/index' };
const editor = { key: 'editor-1', name: 'manage-workouts/[programId]/manage-session/[sessionIndex]/index' };

describe('goToRoutinesActions', () => {
  it('drops the program page and editor rather than stacking a second Routines screen', () => {
    expect(goToRoutinesActions(rootStateWith({ routines: [routinesScreen, programPage, editor] }))).toEqual([
      {
        type: 'RESET',
        payload: { key: 'routines', index: 0, routes: [{ key: 'index-1', name: 'index', params: undefined }] },
        target: 'routines',
      },
      { type: 'JUMP_TO', payload: { name: 'routines' }, target: 'tabs' },
    ]);
  });

  it('shows the program asked for, without the old path', () => {
    expect(goToRoutinesActions(rootStateWith({ routines: [routinesScreen] }), 'abc-123')?.[0]).toEqual({
      type: 'RESET',
      payload: {
        key: 'routines',
        index: 0,
        routes: [{ key: 'index-1', name: 'index', params: { focusprogramId: 'abc-123' } }],
      },
      target: 'routines',
    });
  });

  it('puts the Routines screen under a stack that started on another screen', () => {
    const importPreview = { key: 'import-1', name: 'import-plan' };

    expect(goToRoutinesActions(rootStateWith({ routines: [importPreview] }), 'abc-123')?.[0]).toEqual({
      type: 'RESET',
      payload: { key: 'routines', index: 0, routes: [{ name: 'index', params: { focusprogramId: 'abc-123' } }] },
      target: 'routines',
    });
  });

  it('opens the Routines tab on its screen when it has never been opened', () => {
    expect(goToRoutinesActions(rootStateWith({}), 'abc-123')).toEqual([
      {
        type: 'JUMP_TO',
        payload: { name: 'routines', params: { screen: 'index', params: { focusprogramId: 'abc-123' } } },
        target: 'tabs',
      },
    ]);
  });

  it("closes what is open over the tabs on the app's root stack, not expo-router's container", () => {
    const feed = { key: 'feed-1', name: 'feed' };
    const detail = { key: 'detail-1', name: 'workout-detail/index' };

    expect(goToRoutinesActions(rootStateWith({ routines: [routinesScreen], over: [feed, detail] }))).toEqual([
      { type: 'POP', payload: { count: 2 }, target: 'root' },
      {
        type: 'RESET',
        payload: { key: 'routines', index: 0, routes: [{ key: 'index-1', name: 'index', params: undefined }] },
        target: 'routines',
      },
      { type: 'JUMP_TO', payload: { name: 'routines' }, target: 'tabs' },
    ]);
  });

  it('is undefined before the tabs are in the state', () => {
    expect(goToRoutinesActions(undefined)).toBeUndefined();
    expect(
      goToRoutinesActions({
        key: 'container',
        routes: [{ key: '__root-route', name: '__root', state: { key: 'root', routes: [{ name: 'feed' }] } }],
      }),
    ).toBeUndefined();
  });
});

describe('openImportPlanActions', () => {
  const sheet = { key: 'sheet-1', name: 'routine-exercise-editor' };
  const share = { key: 'share-1', name: 'share' };

  it('opens a warm link from a root sheet above the same tabs and Routines editor', () => {
    const routines = [routinesScreen, programPage, editor];
    const root = rootStateWith({ routines, over: [sheet, share] });
    const rootStack = root.routes[0]!.state!;
    const actions = openImportPlanActions(root);
    expect(actions).toEqual([
      { type: 'POP', target: 'root', payload: { count: 2 } },
      { type: 'NAVIGATE', target: 'routines', payload: { name: 'import-plan' } },
    ]);

    const router = StackRouter({});
    type StackAction = Parameters<typeof router.getStateForAction>[1];
    const rootOptions = {
      routeNames: ['(tabs)', sheet.name, share.name],
      routeParamList: {},
      routeGetIdList: {},
    };
    const before = router.getRehydratedState(
      { ...rootStack, routes: rootStack.routes.map(({ key, name }) => ({ key, name })) },
      rootOptions,
    );
    const after = router.getStateForAction(before, actions![0] as StackAction, rootOptions);
    expect(after?.routes).toHaveLength(1);
    expect(after?.routes[0]).toMatchObject({ name: '(tabs)', key: 'tabs-route' });

    const routinesOptions = {
      routeNames: [...routines.map(({ name }) => name), 'import-plan'],
      routeParamList: {},
      routeGetIdList: {},
    };
    const routinesBefore = router.getRehydratedState({ routes: routines }, routinesOptions);
    const routinesAfter = router.getStateForAction(routinesBefore, actions![1] as StackAction, routinesOptions);
    expect(routinesAfter?.index).toBe(3);
    expect(routinesAfter?.routes).toMatchObject([...routines, { name: 'import-plan' }]);
    expect(router.shouldActionChangeFocus(actions![1]!)).toBe(true);
  });

  it('targets the existing Routines stack with no root screens to pop', () => {
    expect(openImportPlanActions(rootStateWith({ routines: [routinesScreen] }))).toEqual([
      { type: 'NAVIGATE', target: 'routines', payload: { name: 'import-plan' } },
    ]);
  });

  it('opens the first preview above the Routines index when its tab is still lazy', () => {
    expect(openImportPlanActions(rootStateWith({ over: [share] }))).toEqual([
      { type: 'POP', target: 'root', payload: { count: 1 } },
      {
        type: 'JUMP_TO',
        target: 'tabs',
        payload: { name: 'routines', params: { screen: 'import-plan', initial: false } },
      },
    ]);
  });

  it('reuses the anchored tabs route before any tab state is initialized', () => {
    const root = { key: 'root', routes: [{ name: '(tabs)' }, share] };
    expect(openImportPlanActions(root)).toEqual([
      { type: 'POP', target: 'root', payload: { count: 1 } },
      {
        type: 'NAVIGATE',
        target: 'root',
        payload: { name: '(tabs)', params: { screen: 'routines', params: { screen: 'import-plan', initial: false } } },
      },
    ]);
  });
});

describe('importScreensOnTop', () => {
  const name = (n: string) => ({ name: n });

  it('counts the picker page and preview over the editor they were opened from', () => {
    expect(importScreensOnTop(['index', editor.name, 'import-plan-info', 'import-plan'].map(name))).toBe(2);
  });

  it('counts only the preview when a file was opened over the Routines screen', () => {
    expect(importScreensOnTop(['index', 'import-plan'].map(name))).toBe(1);
  });

  it('leaves the one route of a stack that started on the preview', () => {
    expect(importScreensOnTop([name('import-plan')])).toBe(0);
  });

  it('is 0 when no import screen is on top', () => {
    expect(importScreensOnTop(['index', 'import-plan', programPage.name].map(name))).toBe(0);
  });
});
