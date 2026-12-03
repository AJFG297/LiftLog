import { KeyValueStore } from '@/services/key-value-store';
import { PreferenceService } from '@/services/preference-service';
import { DayOfWeek } from '@js-joda/core';
import { describe, expect, it } from 'vitest';
import {
  BACKUP_PREFERENCE_KEYS,
  collectBackupPreferences,
  parseBackupPreferences,
  remapPinnedLifts,
} from './backup-preferences';
import { preferenceKeys, type PrefValue } from './registry';

describe('backup preferences', () => {
  it('round-trips the 20 portable preferences in key order', async () => {
    const values = {
      availablePlates: { kilograms: [2.5, 5], pounds: [5, 10], confirmedUnits: ['kilograms'] },
      barWeight: { kilograms: 15, pounds: 35 },
      colorSchemeSeed: '#abcdef',
      firstDayOfWeek: DayOfWeek.MONDAY,
      keepScreenAwakeDuringWorkout: false,
      logRpe: true,
      notesExpandedByDefault: false,
      pinnedLifts: ['bench', 'squat'],
      plansSortOrder: 'recent',
      preferredLanguage: 'fr',
      progressTab: 'training',
      restNotifications: false,
      restTimersEnabled: false,
      scaleWarmupsWithWorkingWeight: true,
      showBodyweight: false,
      showFeed: false,
      showPostWorkoutSummary: false,
      themeMode: 'dark',
      trueBlackDarkTheme: true,
      useImperialUnits: true,
    } satisfies { [K in (typeof BACKUP_PREFERENCE_KEYS)[number]]: PrefValue<K> };
    const service = new PreferenceService(new KeyValueStore());
    await Promise.all(BACKUP_PREFERENCE_KEYS.map((key) => service.setPreference(key, values[key])));

    const rows = await collectBackupPreferences(service);

    expect(rows.map(({ key }) => key)).toEqual(Object.keys(values).sort());
    expect(Object.fromEntries(parseBackupPreferences(rows).map(({ key, value }) => [key, value]))).toEqual(values);
    await service.setPreferredLanguage(undefined);
    const systemDefaultRows = await collectBackupPreferences(service);
    expect(systemDefaultRows).toContainEqual({ key: 'preferredLanguage', value: '' });
    expect(parseBackupPreferences(systemDefaultRows)).toContainEqual({ key: 'preferredLanguage', value: undefined });
  });

  it('excludes device-local and unknown keys', async () => {
    const excluded = [
      'appIcon',
      'backupIncludeFeedAccount',
      'dismissedAndroidPreviewReleaseId',
      'exportToHealthAggregator',
      'lastBackup',
      'lastSeenWhatsNewId',
      'tipToShow',
      'welcomeWizardCompleted',
    ];
    expect(preferenceKeys.filter((key) => !BACKUP_PREFERENCE_KEYS.some((allowed) => allowed === key)).sort()).toEqual(
      excluded,
    );
    const service = new PreferenceService(new KeyValueStore());
    await service.setPreference('exportToHealthAggregator', true);
    await service.setPreference('welcomeWizardCompleted', true);
    expect((await collectBackupPreferences(service)).some(({ key }) => excluded.includes(key))).toBe(false);
    expect(
      parseBackupPreferences([...excluded, 'unknown', '__proto__'].map((key) => ({ key, value: 'True' }))),
    ).toEqual([]);
  });

  it('ignores malformed codec values and unsupported languages', () => {
    expect(
      parseBackupPreferences([
        { key: 'availablePlates', value: '{"kilograms":[-1],"pounds":[10]}' },
        { key: 'barWeight', value: '{"kilograms":15}' },
        { key: 'colorSchemeSeed', value: '#abc' },
        { key: 'firstDayOfWeek', value: '8' },
        { key: 'logRpe', value: 'maybe' },
        { key: 'pinnedLifts', value: '[1]' },
        { key: 'themeMode', value: 'purple' },
        { key: 'preferredLanguage', value: 'zz' },
      ]),
    ).toEqual([]);
  });

  it('normalizes the legacy Simplified Chinese language code', () => {
    expect(parseBackupPreferences([{ key: 'preferredLanguage', value: 'zh_Hans' }])).toEqual([
      { key: 'preferredLanguage', value: 'zh-hans' },
    ]);
  });

  it('remaps pinned exercise IDs through committed merge rounds and preserves order without duplicates', () => {
    const rounds = [
      [{ survivor: { id: 'user-lunge' }, mergedIds: ['user-lunges'] }],
      [{ survivor: { id: 'catalog-lunge' }, mergedIds: ['user-lunge'] }],
    ] as never;
    expect(remapPinnedLifts(['bench', 'user-lunges', 'user-lunge', 'catalog-lunge', 'squat'], rounds)).toEqual([
      'bench',
      'catalog-lunge',
      'squat',
    ]);
  });
});
