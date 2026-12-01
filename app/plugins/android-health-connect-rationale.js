const { AndroidConfig, withBaseMod } = require('@expo/config-plugins');

const activityName = 'expo.modules.nativelib.HealthConnectPrivacyActivity';
const aliasName = 'ViewPermissionUsageActivity';
const rationaleAction = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
const named = (name) => ({ $: { 'android:name': name } });

function withHealthConnectRationale(config) {
  // Expo runs the most recently registered mod first. Apply this edit after the plugin it wraps.
  return withBaseMod(config, {
    platform: 'android',
    mod: 'manifest',
    async action(config) {
      config = await config.modRequest.nextMod(config);
      const { getMainActivityOrThrow, getMainApplicationOrThrow } = AndroidConfig.Manifest;
      const application = getMainApplicationOrThrow(config.modResults);
      const mainActivity = getMainActivityOrThrow(config.modResults);

      mainActivity['intent-filter'] = (mainActivity['intent-filter'] ?? []).filter(
        (filter) => !filter.action?.some((action) => action.$['android:name'] === rationaleAction),
      );

      application.activity = [
        ...(application.activity ?? []).filter((activity) => activity.$['android:name'] !== activityName),
        {
          $: { 'android:name': activityName, 'android:exported': 'true', 'android:label': 'Forza Privacy Policy' },
          'intent-filter': [{ action: [named(rationaleAction)] }],
        },
      ];
      application['activity-alias'] = [
        ...(application['activity-alias'] ?? []).filter((alias) => alias.$['android:name'] !== aliasName),
        {
          $: {
            'android:name': aliasName,
            'android:targetActivity': activityName,
            'android:exported': 'true',
            'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
          },
          'intent-filter': [
            {
              action: [named('android.intent.action.VIEW_PERMISSION_USAGE')],
              category: [named('android.intent.category.HEALTH_PERMISSIONS')],
            },
          ],
        },
      ];
      return config;
    },
  });
}

module.exports = withHealthConnectRationale;
