import type { ExerciseId } from '@/models/blueprint-models';
import type { ExerciseMerge } from '@/models/exercise-merge';
import type { PreferenceService } from '@/services/preference-service';
import { supportedLanguages } from '@/services/tolgee';
import { preferenceRegistry, type PrefDescriptor, type PrefKey, type PrefValue } from './registry';

export const BACKUP_PREFERENCE_TABLE = 'backup_preference';

export const BACKUP_PREFERENCE_KEYS = [
  'availablePlates',
  'barWeight',
  'colorSchemeSeed',
  'firstDayOfWeek',
  'keepScreenAwakeDuringWorkout',
  'logRpe',
  'notesExpandedByDefault',
  'pinnedLifts',
  'plansSortOrder',
  'preferredLanguage',
  'progressTab',
  'restNotifications',
  'restTimersEnabled',
  'scaleWarmupsWithWorkingWeight',
  'showBodyweight',
  'showFeed',
  'showPostWorkoutSummary',
  'themeMode',
  'trueBlackDarkTheme',
  'useImperialUnits',
] as const satisfies readonly PrefKey[];

export type BackupPreferenceKey = (typeof BACKUP_PREFERENCE_KEYS)[number];

const backupPreferenceKeys: ReadonlySet<string> = new Set(BACKUP_PREFERENCE_KEYS);
const descriptors: { [K in BackupPreferenceKey]: PrefDescriptor<PrefValue<K>> } = preferenceRegistry;

function isBackupPreferenceKey(key: string): key is BackupPreferenceKey {
  return backupPreferenceKeys.has(key);
}

function serialize<K extends BackupPreferenceKey>(key: K, value: PrefValue<K>) {
  if (key === 'preferredLanguage' && value === undefined) {
    return [{ key, value: '' }];
  }
  const serialized = descriptors[key].codec?.serialize(value);
  return serialized === undefined ? [] : [{ key, value: serialized }];
}

export async function collectBackupPreferences(
  preferenceService: PreferenceService,
): Promise<Array<{ key: BackupPreferenceKey; value: string }>> {
  const entries = await Promise.all(
    BACKUP_PREFERENCE_KEYS.map(async (key) =>
      key === 'preferredLanguage'
        ? serialize(key, preferenceService.getPreferredLanguage())
        : serialize(key, await preferenceService.getPreference(key)),
    ),
  );
  return entries.flat();
}

export type ParsedBackupPreference = {
  [K in BackupPreferenceKey]: { key: K; value: PrefValue<K> };
}[BackupPreferenceKey];

export function parseBackupPreferences(rows: ReadonlyArray<{ key: string; value: string }>): ParsedBackupPreference[] {
  return rows.flatMap(({ key, value: raw }): ParsedBackupPreference[] => {
    if (!isBackupPreferenceKey(key) || typeof raw !== 'string') return [];
    if (key === 'preferredLanguage' && raw === '') {
      return [{ key, value: undefined }];
    }
    const codec = descriptors[key].codec;
    const normalized = key === 'preferredLanguage' && raw === 'zh_Hans' ? 'zh-hans' : raw;
    const value = codec?.deserialize(normalized);
    if (value === undefined) return [];
    if (key === 'preferredLanguage' && !supportedLanguages.some(({ code }) => code === value)) return [];
    // The local codecs fall back for malformed booleans and colors. Backup rows must be explicit.
    if (typeof value === 'boolean' && raw !== 'True' && raw !== 'False') return [];
    if (key === 'colorSchemeSeed' && raw !== value) return [];
    return [{ key, value } as ParsedBackupPreference];
  });
}

export function remapPinnedLifts(
  pins: readonly ExerciseId[],
  rounds: readonly (readonly ExerciseMerge[])[],
): ExerciseId[] {
  if (!pins.length || !rounds.length) return [...pins];
  const seen = new Set<ExerciseId>();
  const remapped: ExerciseId[] = [];
  for (const original of pins) {
    let id = original;
    for (const round of rounds) {
      const merge = round.find((entry) => entry.mergedIds.includes(id));
      if (merge) id = merge.survivor.id;
    }
    if (!seen.has(id)) {
      seen.add(id);
      remapped.push(id);
    }
  }
  return remapped;
}
