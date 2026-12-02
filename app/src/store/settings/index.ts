import { Backend } from '@/models/backend';
import { whatsNewEntries, WhatsNewEntry } from '@/models/whats-new';
import type { RootState } from '@/store';
import { FeedBackupData } from '@/models/backup';
import type { ExternalImportFormat } from '@/services/csv-import';
import type { LoadUnit } from '@/models/weight';
import { confirmFeedImport, feedImportFinished } from '@/store/feed';
import { createAction, createSlice, PayloadAction } from '@reduxjs/toolkit';
import {
  isPreferenceAction,
  LastBackup,
  preferenceKeys,
  preferenceRegistry,
  preferenceSetters,
  PrefKey,
  PrefValue,
  RemoteBackupSettings,
} from './registry';

export type { ColorSchemeSeed, ThemeMode } from './codecs';
export type { RemoteBackupSettings, LastBackup };
export type { ExternalImportFormat };

type PreferenceState = { [K in PrefKey]: PrefValue<K> };
type BackupImportFlow =
  | { kind: 'idle' | 'pickBackup' | 'confirmBackup' | 'restoreBackup' | 'restoreFeed' }
  | { kind: 'confirmFeed'; backup: FeedBackupData };
type SettingsState = PreferenceState & { isHydrated: boolean; backupImport: BackupImportFlow };

const initialState: SettingsState = {
  ...(Object.fromEntries(preferenceKeys.map((key) => [key, preferenceRegistry[key].default])) as PreferenceState),
  isHydrated: false,
  backupImport: { kind: 'idle' },
};

/** What the exported selectors need off the root state. */
export type SettingsRootState = { settings: SettingsState };
const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {
    setIsHydrated(state, action: PayloadAction<boolean>) {
      state.isHydrated = action.payload;
    },
    promptIncomingBackup(state) {
      state.backupImport = { kind: 'confirmBackup' };
    },
    dismissBackupImportPrompt(state) {
      state.backupImport = { kind: 'idle' };
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(backupPickerStarted, (state) => {
        if (state.backupImport.kind === 'idle') state.backupImport = { kind: 'pickBackup' };
      })
      .addCase(backupPickerFinished, (state) => {
        if (state.backupImport.kind === 'pickBackup') state.backupImport = { kind: 'idle' };
      })
      .addCase(backupRestoreStarted, (state) => {
        state.backupImport = { kind: 'restoreBackup' };
      })
      .addCase(backupRestoreFinished, (state) => {
        if (state.backupImport.kind === 'restoreBackup') state.backupImport = { kind: 'idle' };
      })
      .addCase(beginFeedImport, (state, { payload }) => {
        state.backupImport = { kind: 'confirmFeed', backup: payload };
      })
      .addCase(confirmFeedImport, (state) => {
        state.backupImport = { kind: 'restoreFeed' };
      })
      .addCase(feedImportFinished, (state) => {
        if (state.backupImport.kind === 'restoreFeed') state.backupImport = { kind: 'idle' };
      });

    // Every generated setter carries its key in `meta`, so one matcher applies
    // them all - no per-key reducer.
    builder.addMatcher(isPreferenceAction, (state, action) => {
      (state as Record<PrefKey, unknown>)[action.meta.prefKey] = action.payload;
    });
  },
  selectors: {
    selectPreferredWeightUnit: (state): LoadUnit => (state.useImperialUnits ? 'pounds' : 'kilograms'),
    selectBackupImportFlow: (state) => state.backupImport,
  },
});
export const initializeSettingsStateSlice = createAction('initializeSettingsStateSlice');
export type PlaintextExportFormat = 'CSV' | 'JSON';

export const importData = createAction('importData');
export const importDataFromBytes = createAction<{ bytes: Uint8Array }>('importDataFromBytes');
export const receiveIncomingBackup = createAction<{ bytes: Uint8Array }>('receiveIncomingBackup');
export const backupPickerStarted = createAction('backupPickerStarted');
export const backupPickerFinished = createAction('backupPickerFinished');
export const backupRestoreStarted = createAction('backupRestoreStarted');
export const backupRestoreFinished = createAction('backupRestoreFinished');
export const beginFeedImport = createAction<FeedBackupData>('beginFeedImport');
export const exportData = createAction<{ includeFeed: boolean }>('exportData');

export const exportPlainText = createAction<{ format: PlaintextExportFormat }>('exportPlainText');

/** Pick a third-party export file and merge history through HistoryImport. */
export const importFromExternal = createAction<{ format: ExternalImportFormat }>('importFromExternal');

export const executeRemoteBackup = createAction<{
  /** Overrides the assigned backup backend, so the settings screen can test one before saving it. */
  backend?: Backend;
  force?: boolean;
}>('executeRemoteBackup');

export const remoteBackupSucceeded = createAction('remoteBackupSucceeded');

export const { dismissBackupImportPrompt, promptIncomingBackup, setIsHydrated } = settingsSlice.actions;
export const { selectBackupImportFlow } = settingsSlice.selectors;

export const {
  setUseImperialUnits,
  setShowBodyweight,
  setTipToShow,
  setLastSeenWhatsNewId,
  setDismissedAndroidPreviewReleaseId,
  setShowFeed,
  setRestNotifications,
  setRestTimersEnabled,
  setWelcomeWizardCompleted,
  setBackupIncludeFeedAccount,
  setLastBackup,
  setColorSchemeSeed,
  setFirstDayOfWeek,
  setPlansSortOrder,
  setProgressTab,
  setPinnedLifts,
  setPreferredLanguage,
  setNotesExpandedByDefault,
  setKeepScreenAwakeDuringWorkout,
  setExportToHealthAggregator,
  setShowPostWorkoutSummary,
  setLogRpe,
  setScaleWarmupsWithWorkingWeight,
  setTrueBlackDarkTheme,
  setThemeMode,
  setBarWeight,
  setAvailablePlates,
  setAppIcon,
} = preferenceSetters;

export const { selectPreferredWeightUnit } = settingsSlice.selectors;

export const selectApplicableWhatsNew = (state: RootState): WhatsNewEntry[] =>
  whatsNewEntries.filter((entry) => entry.condition?.(state) ?? true);

export const selectUnseenWhatsNew = (state: RootState): WhatsNewEntry[] =>
  selectApplicableWhatsNew(state).filter((entry) => entry.id > state.settings.lastSeenWhatsNewId);

export const selectHasUnseenWhatsNew = (state: RootState): boolean => selectUnseenWhatsNew(state).length > 0;

export const settingsReducer = settingsSlice.reducer;
