import { RemoteData } from '@/models/remote';
import { AddEffectFn } from '@/store/store';
import {
  initializeSettingsStateSlice,
  setAppIcon,
  setExportToHealthAggregator,
  setIsHydrated,
  setLastBackup,
  setPreferredLanguage,
  setProToken,
} from '@/store/settings';
import {
  buildPreferenceAction,
  isPreferenceAction,
  preferenceKeys,
  preferenceRegistry,
  PrefKey,
  PrefValue,
  setterForKey,
} from '@/store/settings/registry';
import { addExportBackupEffects } from '@/store/settings/export-backup-effects';
import { addExportPlaintextEffects } from '@/store/settings/export-plaintext-effects';
import { addImportBackupEffects } from '@/store/settings/import-backup-effects';
import { addImportExternalEffects } from '@/store/settings/import-external-effects';
import { addRemoteBackupEffects } from '@/store/settings/remote-backup-effects';

import Purchases from 'react-native-purchases';
import { I18nManager, Platform } from 'react-native';
import { detectLanguageFromDateLocale } from '@/utils/language-detector';
import { supportedLanguages } from '@/services/tolgee';
import { initializeStoredSessionsStateSlice } from '@/store/stored-sessions';
import { builtInBackendId } from '@/models/backend';

// Read every generically-hydrated key, then dispatch its setter.
async function hydrateGenericPreferences(
  preferenceService: { getPreference: <K extends PrefKey>(key: K) => Promise<PrefValue<K>> },
  dispatch: (action: unknown) => void,
) {
  const keys = preferenceKeys.filter(
    (key) => preferenceRegistry[key].codec && (preferenceRegistry[key].hydrate ?? 'generic') === 'generic',
  );
  await Promise.all(
    keys.map(async (key) => {
      const value = await preferenceService.getPreference(key);
      dispatch(buildPreferenceAction(key, value));
    }),
  );
}

export function applySettingsEffects(addEffect: AddEffectFn) {
  addEffect(
    initializeSettingsStateSlice,
    async (_, { cancelActiveListeners, dispatch, extra: { preferenceService, appIconService, logger } }) => {
      const start = performance.now();
      cancelActiveListeners();

      await hydrateGenericPreferences(preferenceService, dispatch);

      // Bespoke hydration: sync read, composite keys, and composed values.
      dispatch(setPreferredLanguage(preferenceService.getPreferredLanguage()));
      try {
        if (appIconService.isSupported()) {
          dispatch(setAppIcon(appIconService.getIcon()));
        }
      } catch (err) {
        logger.error('Failed to read the app icon', err);
      }

      const [lastSuccessfulRemoteBackupHash, lastBackupTime, lastBackupBackendId] = await Promise.all([
        preferenceService.getLastSuccessfulRemoteBackupHash(),
        preferenceService.getLastBackupTime(),
        preferenceService.getLastBackupBackendId(),
      ]);
      dispatch(
        setLastBackup(
          lastSuccessfulRemoteBackupHash
            ? RemoteData.success({
                lastSuccessfulRemoteBackupHash: lastSuccessfulRemoteBackupHash,
                lastBackupTime: lastBackupTime,
                backendId: lastBackupBackendId ?? builtInBackendId,
              })
            : RemoteData.notAsked(),
        ),
      );

      const proToken = await preferenceService.getProToken();
      dispatch(setProToken(proToken));

      // Only builds made with a RevenueCat key set it up; configure() throws without one, which would stop
      // the app from hydrating. A sideloaded build without the key behaves like a dev build: no purchases.
      const revenueCatApiKey =
        Platform.OS === 'ios'
          ? process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY
          : Platform.OS === 'android'
            ? process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY
            : undefined;
      if (!__DEV__ && revenueCatApiKey) {
        Purchases.configure({ apiKey: revenueCatApiKey });
      }
      // migrate pro token to a revenuecat
      if (proToken && !proToken.startsWith('$RCAnonymousID')) {
        try {
          const customerInfo = await Purchases.getCustomerInfo();
          await Purchases.syncPurchases();
          dispatch(setProToken(customerInfo.originalAppUserId));
          await preferenceService.setProToken(customerInfo.originalAppUserId);
        } catch (err) {
          logger.error('Failed to migrate user', err);
        }
      }
      dispatch(setIsHydrated(true));
      dispatch(initializeStoredSessionsStateSlice());
      const end = performance.now();
      logger.log(`initializeSettingsStateSlice effect took ${(end - start).toFixed(2)}ms`);
    },
  );

  // Generic persistence: one matcher over every key that opts into auto write-back.
  // The isHydrated guard stops the hydration dispatches above from writing straight
  // back what they just read.
  const persistedSetters = preferenceKeys
    .filter((key) => preferenceRegistry[key].codec && preferenceRegistry[key].persist !== false)
    .map((key) => setterForKey(key));
  addEffect(persistedSetters, async (action, { stateAfterReduce, extra: { preferenceService } }) => {
    if (!stateAfterReduce.settings.isHydrated || !isPreferenceAction(action)) {
      return;
    }
    await preferenceService.setPreference(action.meta.prefKey, action.payload as PrefValue<PrefKey>);
  });

  // Bespoke write-back for keys the generic effect skips (persist: false).
  addEffect(setPreferredLanguage, async (action, { stateAfterReduce, extra: { preferenceService, tolgee } }) => {
    if (stateAfterReduce.settings.isHydrated) {
      await preferenceService.setPreferredLanguage(action.payload);
    }
    const languageCode = action.payload ?? detectLanguageFromDateLocale(supportedLanguages.map((x) => x.code)) ?? 'en';
    const languageSettings = supportedLanguages.find((x) => x.code === languageCode);
    await tolgee.changeLanguage(languageCode);
    I18nManager.forceRTL(!!languageSettings?.isRTL);
  });

  addEffect(
    setExportToHealthAggregator,
    async (action, { stateAfterReduce, dispatch, extra: { preferenceService, healthExportService } }) => {
      if (action.payload && !healthExportService.canExport()) {
        dispatch(setExportToHealthAggregator(false));
        return;
      }
      if (stateAfterReduce.settings.isHydrated) {
        if (action.payload) {
          await healthExportService.requestPermission();
        }
        await preferenceService.setPreference('exportToHealthAggregator', action.payload);
      }
    },
  );

  // The launcher is the source of truth. Requests are serialized so an older failure cannot
  // overwrite a newer selection; only the latest request reconciles Redux back to the launcher.
  let appIconQueue = Promise.resolve();
  let latestAppIconRequest = 0;

  addEffect(setAppIcon, async (action, { stateAfterReduce, getState, dispatch, extra: { appIconService, logger } }) => {
    if (!stateAfterReduce.settings.isHydrated) {
      return;
    }
    const requestId = ++latestAppIconRequest;
    let reconcileTo: typeof action.payload | null = null;
    const run = async () => {
      if (requestId !== latestAppIconRequest) {
        return;
      }
      if (!appIconService.isSupported()) {
        const actual = appIconService.getIcon();
        if (getState().settings.appIcon !== actual) {
          reconcileTo = actual;
        }
        return;
      }
      if (action.payload === appIconService.getIcon()) {
        return;
      }
      try {
        await appIconService.setIcon(action.payload);
      } catch (err) {
        logger.error('Failed to change the app icon', err);
      }
      if (requestId === latestAppIconRequest) {
        const actual = appIconService.getIcon();
        if (getState().settings.appIcon !== actual) {
          reconcileTo = actual;
        }
      }
    };
    const pending = appIconQueue.then(run, run);
    appIconQueue = pending;
    await pending;
    if (reconcileTo !== null && requestId === latestAppIconRequest && getState().settings.appIcon !== reconcileTo) {
      dispatch(setAppIcon(reconcileTo));
    }
  });

  addEffect(setProToken, async (action, { stateAfterReduce, extra: { preferenceService } }) => {
    if (stateAfterReduce.settings.isHydrated) {
      await preferenceService.setProToken(action.payload);
    }
  });

  addEffect(setLastBackup, async (action, { stateAfterReduce, extra: { preferenceService } }) => {
    if (stateAfterReduce.settings.isHydrated && action.payload.isSuccess()) {
      await preferenceService.setLastBackupTime(action.payload.data.lastBackupTime);
      await preferenceService.setLastSuccessfulRemoteBackupHash(action.payload.data.lastSuccessfulRemoteBackupHash);
      await preferenceService.setLastBackupBackendId(action.payload.data.backendId);
    }
  });

  addExportPlaintextEffects(addEffect);
  addExportBackupEffects(addEffect);
  addImportBackupEffects(addEffect);
  addImportExternalEffects(addEffect);
  addRemoteBackupEffects(addEffect);
}
