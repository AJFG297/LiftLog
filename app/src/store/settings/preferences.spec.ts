import { describe, expect, it, vi } from 'vitest';

import { createAddEffectTestBed } from '@/utils/__test__/add-effect-testbed';
import { applySettingsEffects } from '@/store/settings/effects';
import { combineReducers } from '@reduxjs/toolkit';
import type { AppIconKey } from '@/models/app-icon';
import {
  initializeSettingsStateSlice,
  setAppIcon,
  setColorSchemeSeed,
  setDismissedAndroidPreviewReleaseId,
  setExportToHealthAggregator,
  setIsHydrated,
  setScaleWarmupsWithWorkingWeight,
  settingsReducer,
} from '@/store/settings';
import { initializeStoredSessionsStateSlice } from '@/store/stored-sessions';

describe('settings slice - generated preference actions', () => {
  it('applies a generated setter through the matcher reducer', () => {
    const state = settingsReducer(undefined, setColorSchemeSeed('#abcdef'));
    expect(state.colorSchemeSeed).toBe('#abcdef');
    expect(settingsReducer(state, setScaleWarmupsWithWorkingWeight(true)).scaleWarmupsWithWorkingWeight).toBe(true);
  });

  it('keeps the historical action type string', () => {
    expect(setColorSchemeSeed('#abcdef').type).toBe('settings/setColorSchemeSeed');
  });

  it('seeds initial state from the registry defaults (drift fixed to true)', () => {
    const state = settingsReducer(undefined, { type: '@@init' });
    expect(state.notesExpandedByDefault).toBe(true);
    expect(state.keepScreenAwakeDuringWorkout).toBe(true);
    expect(state.scaleWarmupsWithWorkingWeight).toBe(false);
    expect(state.isHydrated).toBe(false);
  });
});

function makeTestBed(isHydrated: boolean, extraServices?: Record<string, unknown>) {
  const preferenceService = {
    setPreference: vi.fn(() => Promise.resolve()),
  };
  const testBed = createAddEffectTestBed({
    initialState: { settings: { isHydrated } },
    services: { preferenceService, ...extraServices } as never,
  });
  applySettingsEffects(testBed.addEffect);
  return { testBed, preferenceService };
}

describe('settings effects - generic persistence', () => {
  it('persists a generic preference when hydrated', async () => {
    const { testBed, preferenceService } = makeTestBed(true);
    await testBed.dispatchHandled(setColorSchemeSeed('#abcdef'));
    expect(preferenceService.setPreference).toHaveBeenCalledWith('colorSchemeSeed', '#abcdef');
    await testBed.dispatchHandled(setDismissedAndroidPreviewReleaseId('2026-11-23-430c8168'));
    expect(preferenceService.setPreference).toHaveBeenCalledWith(
      'dismissedAndroidPreviewReleaseId',
      '2026-11-23-430c8168',
    );
  });

  it('does not persist before hydration', async () => {
    const { testBed, preferenceService } = makeTestBed(false);
    await testBed.dispatchHandled(setColorSchemeSeed('#abcdef'));
    expect(preferenceService.setPreference).not.toHaveBeenCalled();
  });

  it('routes a persist:false key through its bespoke effect, not the generic one', async () => {
    const appIconService = fakeAppIconService({ supported: true });
    const { testBed, preferenceService } = makeTestBed(true, { appIconService });
    await testBed.dispatchHandled(setAppIcon('forest'));
    expect(appIconService.setIcon).toHaveBeenCalledWith('forest');
    expect(preferenceService.setPreference).not.toHaveBeenCalled();
  });
});

describe('settings effects - exportToHealthAggregator gate', () => {
  it.each(['unavailable', 'denied', 'throws'] as const)(
    'reverts and persists false when export is %s',
    async (outcome) => {
      const failure = new Error('Permission request failed');
      const requestPermission = vi.fn(async () => {
        if (outcome === 'throws') throw failure;
        return false;
      });
      const healthExportService = { canExport: () => outcome !== 'unavailable', requestPermission };
      const preferenceService = { setPreference: vi.fn(async () => {}) };
      const testBed = createAddEffectTestBed({
        reducer: combineReducers({ settings: settingsReducer }),
        initialState: { settings: { isHydrated: true } },
        services: { preferenceService, healthExportService },
        runDispatchedEffects: true,
      });
      applySettingsEffects(testBed.addEffect);

      await testBed.dispatchHandled(setExportToHealthAggregator(true));

      expect(testBed.getState().settings.exportToHealthAggregator).toBe(false);
      expect(testBed.getDispatchedAction(setExportToHealthAggregator).payload).toBe(false);
      expect(preferenceService.setPreference).toHaveBeenCalledExactlyOnceWith('exportToHealthAggregator', false);
      if (outcome === 'throws') {
        expect(testBed.mockServices.logger.error).toHaveBeenCalledWith(
          'Failed to request health export permissions',
          failure,
        );
      }
    },
  );
});

// Stands in for the launcher: `current` is what the OS shows.
function fakeAppIconService(options: { supported: boolean; setIcon?: (icon: AppIconKey) => Promise<boolean> }) {
  const service = {
    current: 'vermilion' as AppIconKey,
    isSupported: vi.fn(() => options.supported),
    getIcon: vi.fn(() => service.current),
    setIcon: vi.fn(
      options.setIcon ??
        ((icon: AppIconKey) => {
          service.current = icon;
          return Promise.resolve(true);
        }),
    ),
  };
  return service;
}

// Runs the real reducer and the effects of every dispatched action, so a revert that re-triggered
// itself would never settle.
function makeAppIconTestBed(appIconService: ReturnType<typeof fakeAppIconService>) {
  const testBed = createAddEffectTestBed({
    initialState: { settings: { isHydrated: true, appIcon: 'vermilion' } },
    services: { appIconService } as never,
    reducer: combineReducers({ settings: settingsReducer }),
    runDispatchedEffects: true,
  });
  applySettingsEffects(testBed.addEffect);
  return testBed;
}

const appIconDispatches = (testBed: ReturnType<typeof makeAppIconTestBed>) =>
  testBed.dispatchedActions.filter((action) => action.type === setAppIcon.type);

describe('settings effects - appIcon', () => {
  it('hydrates from the launcher, not from preferences', async () => {
    const appIconService = fakeAppIconService({ supported: true });
    appIconService.current = 'paper';
    const preferenceService = {
      getPreference: vi.fn(() => Promise.resolve(undefined)),
      getPreferredLanguage: vi.fn(() => undefined),
      getLastSuccessfulRemoteBackupHash: vi.fn(() => Promise.resolve(undefined)),
      getLastBackupTime: vi.fn(() => Promise.resolve(undefined)),
      getLastBackupBackendId: vi.fn(() => Promise.resolve(undefined)),
    };
    const testBed = createAddEffectTestBed({
      initialState: { settings: { isHydrated: false } },
      services: { preferenceService, appIconService } as never,
    });
    applySettingsEffects(testBed.addEffect);

    await testBed.dispatchHandled(initializeSettingsStateSlice());

    expect(testBed.getDispatchedAction(setAppIcon).payload).toBe('paper');
    expect(preferenceService.getPreference).not.toHaveBeenCalledWith('appIcon');
  });

  it('asks the launcher to switch when the user picks an icon', async () => {
    const appIconService = fakeAppIconService({ supported: true });
    const testBed = makeAppIconTestBed(appIconService);

    await testBed.dispatchHandled(setAppIcon('forest'));

    expect(appIconService.setIcon).toHaveBeenCalledWith('forest');
    expect(testBed.getState().settings.appIcon).toBe('forest');
    expect(appIconDispatches(testBed)).toHaveLength(0);
  });

  it('does not switch while hydrating', async () => {
    const appIconService = fakeAppIconService({ supported: true });
    const testBed = makeAppIconTestBed(appIconService);
    testBed.setState({ settings: { ...testBed.getState().settings, isHydrated: false } });

    await testBed.dispatchHandled(setAppIcon('forest'));

    expect(appIconService.setIcon).not.toHaveBeenCalled();
  });

  it('reverts once on a platform without alternate icons', async () => {
    const appIconService = fakeAppIconService({ supported: false });
    const testBed = makeAppIconTestBed(appIconService);

    await testBed.dispatchHandled(setAppIcon('forest'));

    expect(appIconService.setIcon).not.toHaveBeenCalled();
    expect(testBed.getState().settings.appIcon).toBe('vermilion');
    expect(appIconDispatches(testBed).map((action) => action.payload)).toEqual(['vermilion']);
  });

  it('reverts once when the launcher declines the change', async () => {
    const appIconService = fakeAppIconService({ supported: true, setIcon: () => Promise.resolve(false) });
    const testBed = makeAppIconTestBed(appIconService);

    await testBed.dispatchHandled(setAppIcon('forest'));

    expect(testBed.getState().settings.appIcon).toBe('vermilion');
    expect(appIconDispatches(testBed).map((action) => action.payload)).toEqual(['vermilion']);
    expect(appIconService.setIcon).toHaveBeenCalledTimes(1);
  });

  it('reverts once and logs when the change throws', async () => {
    const appIconService = fakeAppIconService({
      supported: true,
      setIcon: () => Promise.reject(new Error('denied')),
    });
    const testBed = makeAppIconTestBed(appIconService);

    await testBed.dispatchHandled(setAppIcon('paper'));

    expect(testBed.getState().settings.appIcon).toBe('vermilion');
    expect(appIconDispatches(testBed).map((action) => action.payload)).toEqual(['vermilion']);
    expect(appIconService.setIcon).toHaveBeenCalledTimes(1);
    expect(testBed.mockServices.logger.error).toHaveBeenCalledWith('Failed to change the app icon', expect.any(Error));
  });

  it('keeps the newer icon when an earlier in-flight request fails', async () => {
    let resolveFirst!: (value: boolean) => void;
    let firstStarted!: () => void;
    const firstInFlight = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    const appIconService = fakeAppIconService({
      supported: true,
      setIcon: (icon) => {
        if (icon === 'forest') {
          firstStarted();
          return new Promise<boolean>((resolve) => {
            resolveFirst = resolve;
          });
        }
        appIconService.current = icon;
        return Promise.resolve(true);
      },
    });
    const testBed = makeAppIconTestBed(appIconService);

    const first = testBed.dispatchHandled(setAppIcon('forest'));
    await firstInFlight;
    const second = testBed.dispatchHandled(setAppIcon('blue'));
    resolveFirst(false);
    await Promise.all([first, second]);

    expect(testBed.getState().settings.appIcon).toBe('blue');
    expect(appIconService.current).toBe('blue');
    expect(appIconDispatches(testBed)).toHaveLength(0);
  });

  it('still completes settings and session hydration when reading the app icon throws', async () => {
    const appIconService = fakeAppIconService({ supported: true });
    appIconService.getIcon.mockImplementation(() => {
      throw new Error('no context');
    });
    const preferenceService = {
      getPreference: vi.fn(() => Promise.resolve(undefined)),
      getPreferredLanguage: vi.fn(() => undefined),
      getLastSuccessfulRemoteBackupHash: vi.fn(() => Promise.resolve(undefined)),
      getLastBackupTime: vi.fn(() => Promise.resolve(undefined)),
      getLastBackupBackendId: vi.fn(() => Promise.resolve(undefined)),
    };
    const testBed = createAddEffectTestBed({
      initialState: { settings: { isHydrated: false } },
      services: { preferenceService, appIconService } as never,
    });
    applySettingsEffects(testBed.addEffect);

    await testBed.dispatchHandled(initializeSettingsStateSlice());

    expect(testBed.getDispatchedAction(setIsHydrated).payload).toBe(true);
    expect(testBed.getDispatchedAction(initializeStoredSessionsStateSlice)).toBeTruthy();
    expect(testBed.mockServices.logger.error).toHaveBeenCalledWith('Failed to read the app icon', expect.any(Error));
  });
});
