import { withStaticPlugin } from '@expo/config-plugins';
import type { AndroidManifest, ExportedConfig } from '@expo/config-plugins/build/Plugin.types';
import { describe, expect, it } from 'vitest';
import appConfig from '../app.json';

const rationale = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
const activityName = 'expo.modules.nativelib.HealthConnectPrivacyActivity';
const launcher = { action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }] };

async function applyRationaleMod(manifest: AndroidManifest, afterExpoHealthConnect: boolean) {
  const projectRoot = process.cwd();
  const base: ExportedConfig = { name: 'Forza', slug: 'liftlog' };
  const config: ExportedConfig = withStaticPlugin(
    afterExpoHealthConnect ? withStaticPlugin(base, { plugin: 'expo-health-connect', projectRoot }) : base,
    { plugin: './plugins/android-health-connect-rationale.js', projectRoot },
  );
  return (
    await config.mods!.android!.manifest!({
      ...config,
      modRawConfig: base,
      modRequest: {
        platform: 'android',
        modName: 'manifest',
        projectRoot,
        platformProjectRoot: `${projectRoot}/android`,
        introspect: true,
      },
      modResults: manifest,
    })
  ).modResults;
}

describe('Android Health Connect rationale config', () => {
  it('runs after expo-health-connect', () => {
    const { plugins } = appConfig.expo;
    expect(plugins[plugins.indexOf('expo-health-connect') + 1]).toBe('./plugins/android-health-connect-rationale.js');
  });

  it.each([true, false])('sets up both rationale entry points with expo-health-connect=%s', async (afterExpo) => {
    const manifest: AndroidManifest = {
      manifest: {
        $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
        queries: [],
        application: [
          {
            $: { 'android:name': '.MainApplication' },
            activity: [{ $: { 'android:name': '.MainActivity' }, 'intent-filter': [launcher] }],
          },
        ],
      },
    };
    const transformed = await applyRationaleMod(manifest, afterExpo);
    expect(transformed.manifest.application?.[0]).toMatchObject({
      activity: [
        { $: { 'android:name': '.MainActivity' }, 'intent-filter': [launcher] },
        {
          $: { 'android:name': activityName, 'android:exported': 'true', 'android:label': 'Forza Privacy Policy' },
          'intent-filter': [{ action: [{ $: { 'android:name': rationale } }] }],
        },
      ],
      'activity-alias': [
        {
          $: {
            'android:name': 'ViewPermissionUsageActivity',
            'android:targetActivity': activityName,
            'android:exported': 'true',
            'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
          },
          'intent-filter': [
            {
              action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }],
              category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
            },
          ],
        },
      ],
    });
    const once = structuredClone(transformed);
    expect(await applyRationaleMod(transformed, afterExpo)).toEqual(once);
  });
});
