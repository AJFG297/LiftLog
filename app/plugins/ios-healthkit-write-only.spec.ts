import { withStaticPlugin } from '@expo/config-plugins';
import type { ExportedConfig } from '@expo/config-plugins/build/Plugin.types';
import { expect, it } from 'vitest';
import appConfig from '../app.json';

it('removes the HealthKit read description after the upstream plugin adds it', async () => {
  const { plugins } = appConfig.expo;
  const healthKitIndex = plugins.findIndex(
    (plugin) => Array.isArray(plugin) && plugin[0] === '@kingstinct/react-native-healthkit',
  );
  expect(plugins[healthKitIndex + 1]).toBe('./plugins/ios-healthkit-write-only.js');

  const projectRoot = process.cwd();
  const base: ExportedConfig = { name: 'Forza', slug: 'liftlog', _internal: { projectRoot } };
  const upstream: ExportedConfig = withStaticPlugin(base, {
    plugin: ['@kingstinct/react-native-healthkit', { NSHealthShareUsageDescription: false }],
    projectRoot,
  });
  const config: ExportedConfig = withStaticPlugin(upstream, {
    plugin: './plugins/ios-healthkit-write-only.js',
    projectRoot,
  });

  const { modResults } = await config.mods!.ios!.infoPlist!({
    ...config,
    modRawConfig: base,
    modRequest: {
      platform: 'ios',
      modName: 'infoPlist',
      projectRoot,
      platformProjectRoot: `${projectRoot}/ios`,
      introspect: true,
    },
    modResults: {},
  });
  expect(modResults).not.toHaveProperty('NSHealthShareUsageDescription');
  expect(modResults).toHaveProperty('NSHealthUpdateUsageDescription');
});
